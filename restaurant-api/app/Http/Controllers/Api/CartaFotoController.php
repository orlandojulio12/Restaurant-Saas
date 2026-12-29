<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\MenuImport;
use App\Models\Product;
use App\Models\Restaurant;
use App\Services\Carta\CartaNoLeida;
use App\Services\Carta\LeeCartas;
use App\Services\PlanService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Intervention\Image\ImageManager;

/**
 * Carta desde foto: el administrador sube la foto de su carta, Claude la lee y
 * devuelve un borrador que se revisa antes de crear nada.
 *
 * Leer y guardar son dos pasos a propósito: la IA se equivoca a veces con los
 * precios, y un precio mal leído que entra solo a la carta lo cobra la caja.
 * Cada lectura cuesta dinero a la plataforma, así que hay un tope mensual por
 * restaurante (services.anthropic.menu_monthly_limit).
 */
class CartaFotoController extends Controller
{
    /** El lado largo que se manda a Claude: más allá no lee mejor y cuesta más. */
    private const LADO_MAXIMO = 1568;

    public function __construct(
        private readonly LeeCartas $lector,
        private readonly PlanService $plans,
    ) {}

    /** Cuántas lecturas lleva el mes y si la función está encendida. */
    public function show(Request $request): JsonResponse
    {
        $restaurant = Restaurant::findOrFail($request->input('restaurant_id'));

        return response()->json($this->estado($restaurant));
    }

    /** Lee la foto y devuelve el borrador. No crea nada. */
    public function read(Request $request): JsonResponse
    {
        $request->validate([
            'photo' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:10240'],
        ]);

        $restaurant = Restaurant::findOrFail($request->input('restaurant_id'));
        $estado     = $this->estado($restaurant);

        if (!$estado['available']) {
            return response()->json([
                'message' => 'La lectura de cartas no está configurada.',
                'error'   => 'no_configurada',
            ], 503);
        }

        if ($estado['remaining'] <= 0) {
            return response()->json([
                'message' => "Ya usaste las {$estado['limit']} lecturas de este mes. El mes que viene se renuevan.",
                'error'   => 'tope_mensual',
            ], 429);
        }

        // PHP corta a los 30 s; la lectura puede tardar más del minuto.
        set_time_limit(200);

        $imagen = ImageManager::gd()->read($request->file('photo')->getPathname());
        $imagen->scaleDown(width: self::LADO_MAXIMO, height: self::LADO_MAXIMO);
        $jpeg = (string) $imagen->toJpeg(85);

        try {
            $leido = $this->lector->leer($jpeg, $restaurant->currency ?: 'COP');
        } catch (CartaNoLeida $e) {
            // Si llegó a gastar tokens, cuenta: el tope es de dinero, no de aciertos.
            if ($e->gastoTokens) {
                $this->registrar($request, config('services.anthropic.menu_model'), $e->tokensEntrada, $e->tokensSalida, 0, false);
            }

            return response()->json(['message' => $e->getMessage(), 'error' => 'no_leida'], 422);
        }

        $categorias = $this->normalizar($leido['categorias'], (int) $restaurant->id);
        $platos     = array_sum(array_map(fn($c) => count($c['products']), $categorias));

        $this->registrar($request, $leido['modelo'], $leido['tokens_entrada'], $leido['tokens_salida'], $platos, $platos > 0);

        if (!$leido['es_carta'] || $platos === 0) {
            return response()->json([
                'message' => 'No vimos platos en esa foto. Prueba con una foto de la carta más cerca y con buena luz.',
                'error'   => 'sin_platos',
                'usage'   => $this->estado($restaurant),
            ], 422);
        }

        return response()->json([
            'categories' => $categorias,
            'usage'      => $this->estado($restaurant),
        ]);
    }

    /**
     * Crea lo que el administrador dejó en el borrador. Las categorías que ya
     * existen (mismo nombre) se reutilizan; los platos siempre se crean.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'categories'                        => ['required', 'array', 'min:1', 'max:50'],
            'categories.*.name'                 => ['required', 'string', 'max:100'],
            'categories.*.products'             => ['required', 'array', 'min:1', 'max:200'],
            'categories.*.products.*.name'        => ['required', 'string', 'max:150'],
            'categories.*.products.*.description' => ['nullable', 'string', 'max:500'],
            'categories.*.products.*.price'       => ['required', 'numeric', 'min:0', 'max:100000000'],
        ]);

        $restaurantId = (int) $request->input('restaurant_id');
        $restaurant   = Restaurant::findOrFail($restaurantId);
        $nuevos       = array_sum(array_map(fn($c) => count($c['products']), $data['categories']));

        // El cupo de platos del plan, contando todos los del borrador.
        $limite = $this->plans->limitFor($restaurant, 'products');
        $actual = $this->plans->usageFor($restaurant, 'products');
        if ($limite > 0 && $actual + $nuevos > $limite) {
            return response()->json([
                'message'  => "Tu plan admite {$limite} platos y con estos te pasarías.",
                'resource' => 'products',
                'limit'    => $limite,
                'current'  => $actual,
            ], 403);
        }

        [$categoriasCreadas, $platosCreados] = DB::transaction(function () use ($data, $restaurantId) {
            $existentes = Category::where('restaurant_id', $restaurantId)->get()
                ->keyBy(fn($c) => $this->clave($c->name));

            $ordenCategoria = (int) Category::where('restaurant_id', $restaurantId)->max('sort_order');
            $ordenPlato     = (int) Product::where('restaurant_id', $restaurantId)->max('sort_order');
            $categoriasCreadas = 0;
            $platosCreados     = 0;

            foreach ($data['categories'] as $cat) {
                $nombre    = trim($cat['name']);
                $categoria = $existentes->get($this->clave($nombre));

                if (!$categoria) {
                    $categoria = Category::create([
                        'restaurant_id' => $restaurantId,
                        'name'          => $nombre,
                        'sort_order'    => ++$ordenCategoria,
                        'is_active'     => true,
                    ]);
                    $existentes->put($this->clave($nombre), $categoria);
                    $categoriasCreadas++;
                }

                foreach ($cat['products'] as $plato) {
                    Product::create([
                        'restaurant_id' => $restaurantId,
                        'category_id'   => $categoria->id,
                        'name'          => trim($plato['name']),
                        'description'   => filled($plato['description'] ?? null) ? trim($plato['description']) : null,
                        'price'         => $plato['price'],
                        'cost'          => 0,
                        'is_available'  => true,
                        'sort_order'    => ++$ordenPlato,
                    ]);
                    $platosCreados++;
                }
            }

            return [$categoriasCreadas, $platosCreados];
        });

        return response()->json([
            'categories_created' => $categoriasCreadas,
            'products_created'   => $platosCreados,
        ], 201);
    }

    /**
     * Limpia lo que devolvió el modelo y marca lo que ya está en la carta, para
     * que el administrador no duplique platos sin darse cuenta.
     *
     * @return list<array{name: string, exists: bool, products: list<array{name: string, description: ?string, price: ?float, exists: bool}>}>
     */
    private function normalizar(array $categorias, int $restaurantId): array
    {
        $categoriasActuales = Category::where('restaurant_id', $restaurantId)->pluck('name')
            ->map(fn($n) => $this->clave($n))->flip();
        $platosActuales = Product::where('restaurant_id', $restaurantId)->pluck('name')
            ->map(fn($n) => $this->clave($n))->flip();

        $salida = [];

        foreach ($categorias as $cat) {
            $platos = [];

            foreach ((array) ($cat['platos'] ?? []) as $plato) {
                $nombre = Str::limit(trim((string) ($plato['nombre'] ?? '')), 150, '');
                if ($nombre === '') {
                    continue;
                }

                $precio = is_numeric($plato['precio'] ?? null) ? round(max(0, (float) $plato['precio']), 2) : null;
                $desc   = trim((string) ($plato['descripcion'] ?? ''));

                $platos[] = [
                    'name'        => $nombre,
                    'description' => $desc === '' ? null : Str::limit($desc, 500, ''),
                    'price'       => $precio,
                    'exists'      => $platosActuales->has($this->clave($nombre)),
                ];
            }

            if (!$platos) {
                continue;
            }

            $nombre = Str::limit(trim((string) ($cat['nombre'] ?? '')), 100, '') ?: 'Carta';

            $salida[] = [
                'name'     => $nombre,
                'exists'   => $categoriasActuales->has($this->clave($nombre)),
                'products' => $platos,
            ];
        }

        return $salida;
    }

    /** «Entradas» y «entradas » son la misma categoría. */
    private function clave(string $nombre): string
    {
        return Str::lower(Str::squish($nombre));
    }

    private function estado(Restaurant $restaurant): array
    {
        $tope = (int) config('services.anthropic.menu_monthly_limit', 10);

        // El mes es el del restaurante, no el de UTC.
        $inicio = $restaurant->localNow()->startOfMonth()->utc();
        $usadas = MenuImport::where('restaurant_id', $restaurant->id)
            ->where('created_at', '>=', $inicio)
            ->count();

        return [
            'available' => $this->lector->disponible(),
            'limit'     => $tope,
            'used'      => $usadas,
            'remaining' => max(0, $tope - $usadas),
        ];
    }

    private function registrar(Request $request, string $modelo, int $entrada, int $salida, int $platos, bool $ok): void
    {
        MenuImport::create([
            'restaurant_id' => $request->input('restaurant_id'),
            'user_id'       => $request->user()?->id,
            'model'         => $modelo,
            'input_tokens'  => $entrada,
            'output_tokens' => $salida,
            'dishes_found'  => $platos,
            'ok'            => $ok,
        ]);
    }
}
