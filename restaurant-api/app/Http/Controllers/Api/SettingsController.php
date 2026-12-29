<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Services\ImageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SettingsController extends Controller
{
    /**
     * Ajustes admitidos en restaurant_settings, con su tipo.
     *
     * La columna `value` es TEXT: sin este mapa todo volvería como string
     * ("1", "0") y el frontend tendría que adivinar el tipo.
     */
    private const SETTINGS = [
        'mode'          => 'string',   // tables | counter | delivery
        'tax_percent'   => 'float',
        'print_kitchen' => 'bool',
        'notify_sound'  => 'bool',
        // Si el pedido del QR pasa por el mesero antes de bajar a cocina.
        'qr_confirm'    => 'bool',
        // Si la mesa pide un código de 4 cifras a quien llega después.
        'qr_table_code' => 'bool',
        // Propina que la caja sugiere al cobrar, en porcentaje. 0 = no se
        // sugiere. Es voluntaria: el cliente siempre puede quitarla.
        'tip_percent'   => 'float',
        // Qué parte del precio puede irse en ingredientes antes de que el plato
        // salga en rojo. 30-35 % es lo habitual en un restaurante.
        'food_cost_target' => 'float',
        // Minutos de espera a partir de los cuales la cocina se da por saturada.
        'kitchen_alert_minutes' => 'int',
        // Menú exprés: mientras está encendido, la carta del QR esconde los
        // platos que tardan más de `express_max_minutes`.
        'express_mode'          => 'bool',
        'express_max_minutes'   => 'int',
    ];

    private const DEFAULTS = [
        'mode'          => 'tables',
        'tax_percent'   => 0,
        'print_kitchen' => true,
        'notify_sound'  => true,
        // Activado por defecto: que un desconocido mande comanda directa a
        // cocina debe ser una decisión consciente del restaurante.
        'qr_confirm'    => true,
        'qr_table_code' => true,
        // El 10 % es la costumbre en Colombia.
        'tip_percent'   => 10,
        'food_cost_target' => 35,
        'kitchen_alert_minutes' => 20,
        'express_mode'          => false,
        'express_max_minutes'   => 10,
    ];

    public function __construct(private readonly ImageService $images) {}

    public function index(Request $request): JsonResponse
    {
        $restaurant = Restaurant::with('plan')->findOrFail($request->input('restaurant_id'));

        return response()->json($this->payload($restaurant));
    }

    public function update(Request $request): JsonResponse
    {
        $restaurant = Restaurant::with('plan')->findOrFail($request->input('restaurant_id'));

        if ($desconocidos = $this->unknownSettings($request)) {
            return response()->json([
                'message' => 'Ajustes no reconocidos: ' . implode(', ', $desconocidos),
                'allowed' => array_keys(self::SETTINGS),
            ], 422);
        }

        $this->exigirMonedaYZonaPropias($request, $restaurant);

        $data = $request->validate([
            // slug queda fuera a propósito: es la URL del menú público y
            // cambiarlo invalidaría los QR ya impresos en las mesas.
            'name'            => ['sometimes', 'required', 'string', 'max:150'],
            'phone'           => ['nullable', 'string', 'max:20'],
            'whatsapp_number' => ['nullable', 'string', 'max:20'],
            'address'         => ['nullable', 'string', 'max:255'],
            'city'            => ['nullable', 'string', 'max:100'],
            'country'         => ['nullable', 'string', 'max:60'],
            'currency'        => ['nullable', 'string', 'max:10'],
            'timezone'        => ['nullable', 'string', 'max:50', 'timezone'],
            // Sin logo_url ni cover_url: con una URL escrita a mano, la
            // siguiente subida borraría el archivo de otro.
            'logo'            => ['nullable', 'image', 'max:5120'],
            // Marca de la carta pública. El hex se valida entero: de él se
            // deriva la paleta del menú, y un valor raro rompería el render.
            'brand_color'     => ['nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'cover'           => ['nullable', 'image', 'max:5120'],

            'settings'                 => ['sometimes', 'array'],
            'settings.mode'            => ['nullable', 'in:tables,counter,delivery'],
            'settings.tax_percent'     => ['nullable', 'numeric', 'min:0', 'max:100'],
            'settings.print_kitchen'   => ['nullable', 'boolean'],
            'settings.notify_sound'    => ['nullable', 'boolean'],
            'settings.qr_confirm'      => ['nullable', 'boolean'],
            'settings.qr_table_code'   => ['nullable', 'boolean'],
            'settings.tip_percent'     => ['nullable', 'numeric', 'min:0', 'max:30'],
            'settings.food_cost_target' => ['nullable', 'numeric', 'min:5', 'max:90'],
            'settings.kitchen_alert_minutes' => ['nullable', 'integer', 'min:5', 'max:120'],
            'settings.express_mode'          => ['nullable', 'boolean'],
            'settings.express_max_minutes'   => ['nullable', 'integer', 'min:1', 'max:120'],
        ]);

        DB::transaction(function () use ($data, $request, $restaurant) {
            $campos = collect($data)
                ->only([
                    'name', 'phone', 'whatsapp_number', 'address', 'city', 'country',
                    'currency', 'timezone', 'brand_color',
                ])
                ->all();

            // Las dos imágenes siguen el mismo camino: se sube la nueva, se
            // guarda, y solo entonces se borra la anterior. Al revés, un fallo
            // al subir dejaría al restaurante sin la que ya tenía.
            $reemplazadas = [];

            foreach (['logo' => 'logo_url', 'cover' => 'cover_url'] as $archivo => $columna) {
                if ($request->hasFile($archivo)) {
                    $reemplazadas[]   = $restaurant->{$columna};
                    $campos[$columna] = $this->images->store(
                        $request->file($archivo),
                        "{$archivo}s/{$restaurant->id}",
                    );
                }
            }

            if ($campos) {
                $restaurant->update($campos);

                foreach ($reemplazadas as $anterior) {
                    if ($this->esPropia($restaurant, $anterior)) {
                        $this->images->delete($anterior);
                    }
                }
            }

            foreach ($data['settings'] ?? [] as $key => $value) {
                RestaurantSetting::updateOrCreate(
                    ['restaurant_id' => $restaurant->id, 'key_name' => $key],
                    ['value' => $this->toStorage($value)]
                );
            }
        });

        return response()->json($this->payload($restaurant->fresh('plan')));
    }

    /**
     * En un lote las mesas y la cuenta son compartidas: la moneda y el corte del
     * día de cada local tienen que ser los de la plazoleta. Se rechaza el envío,
     * aunque venga vacío, en vez de ignorarlo en silencio.
     */
    private function exigirMonedaYZonaPropias(Request $request, Restaurant $restaurant): void
    {
        $enviados = array_filter(['currency', 'timezone'], fn(string $campo) => $request->exists($campo));

        if ($restaurant->esDePlazoleta() && $enviados) {
            throw ValidationException::withMessages(
                array_fill_keys($enviados, 'La moneda y el horario los pone la plazoleta.')
            );
        }
    }

    /** Solo se borra lo que está en las carpetas de este restaurante. */
    private function esPropia(Restaurant $restaurant, ?string $url): bool
    {
        return $url !== null
            && (str_contains($url, "/storage/logos/{$restaurant->id}/")
                || str_contains($url, "/storage/covers/{$restaurant->id}/"))
            && !str_contains($url, '..');
    }

    private function payload(Restaurant $restaurant): array
    {
        return [
            'restaurant' => [
                'id'              => $restaurant->id,
                'name'            => $restaurant->name,
                'slug'            => $restaurant->slug,
                'phone'           => $restaurant->phone,
                'whatsapp_number' => $restaurant->whatsapp_number,
                'address'         => $restaurant->address,
                'city'            => $restaurant->city,
                'country'         => $restaurant->country,
                'logo_url'        => $restaurant->logo_url,
                'brand_color'     => $restaurant->brand_color,
                'cover_url'       => $restaurant->cover_url,
                'currency'        => $restaurant->currency,
                'timezone'        => $restaurant->timezone,
            ],
            'plan' => [
                'name'           => $restaurant->plan?->name,
                'display_name'   => $restaurant->plan?->display_name,
                'has_whatsapp'   => (bool) $restaurant->plan?->has_whatsapp,
                'has_inventory'  => (bool) $restaurant->plan?->has_inventory,
                'has_reports'    => (bool) $restaurant->plan?->has_reports,
                'has_financials' => (bool) $restaurant->plan?->has_financials,
                'has_menu_import' => (bool) $restaurant->plan?->has_menu_import,
            ],
            'settings' => $this->settings($restaurant),
        ];
    }

    /**
     * Ajustes guardados, con los valores por defecto de los que aún no existen.
     */
    private function settings(Restaurant $restaurant): array
    {
        $guardados = RestaurantSetting::where('restaurant_id', $restaurant->id)
            ->pluck('value', 'key_name');

        $salida = [];

        foreach (self::SETTINGS as $key => $tipo) {
            $salida[$key] = $guardados->has($key)
                ? $this->cast($guardados[$key], $tipo)
                : self::DEFAULTS[$key];
        }

        return $salida;
    }

    private function cast(?string $value, string $tipo): string|int|float|bool|null
    {
        return match ($tipo) {
            'bool'  => filter_var($value, FILTER_VALIDATE_BOOL),
            'float' => (float) $value,
            'int'   => (int) $value,
            default => $value,
        };
    }

    private function toStorage(mixed $value): string
    {
        return is_bool($value) ? ($value ? '1' : '0') : (string) $value;
    }

    /**
     * @return string[] claves enviadas que no están en la lista blanca
     */
    private function unknownSettings(Request $request): array
    {
        $enviados = $request->input('settings');

        return is_array($enviados)
            ? array_values(array_diff(array_keys($enviados), array_keys(self::SETTINGS)))
            : [];
    }
}
