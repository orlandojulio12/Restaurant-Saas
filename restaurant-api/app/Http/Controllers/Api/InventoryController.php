<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Ingredient;
use App\Models\IngredientBatch;
use App\Models\InventoryMovement;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Services\InventoryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class InventoryController extends Controller
{
    public function __construct(private readonly InventoryService $inventory) {}

    public function addMovement(Request $request, Ingredient $ingredient): JsonResponse
    {
        $this->authorizeRestaurant($request, $ingredient);


        $data = $request->validate([
            'type'      => ['required', 'in:in,out,adjustment,waste'],
            // En un ajuste no se informa cuánto entra o sale, sino cuánto hay.
            'quantity'  => ['required_unless:type,adjustment', 'nullable', 'numeric', 'gt:0'],
            'new_stock' => ['required_if:type,adjustment', 'nullable', 'numeric', 'min:0'],
            'reason'    => ['nullable', 'string', 'max:255'],
            'unit_cost' => ['nullable', 'numeric', 'min:0'],
            // Solo en entradas: abre un lote que rota FEFO.
            'expires_on' => ['nullable', 'date', 'after_or_equal:today', 'prohibited_unless:type,in'],
        ]);

        $movimiento = $this->inventory->registerMovement(
            ingredient: $ingredient,
            type:       $data['type'],
            quantity:   isset($data['quantity'])  ? (float) $data['quantity']  : null,
            newStock:   isset($data['new_stock']) ? (float) $data['new_stock'] : null,
            reason:     $data['reason'] ?? null,
            unitCost:   isset($data['unit_cost']) ? (float) $data['unit_cost'] : null,
            userId:     $request->user()?->id,
            expiresOn:  $data['expires_on'] ?? null,
        );

        return response()->json([
            'movement'   => $movimiento,
            'ingredient' => $ingredient->fresh(),
        ], 201);
    }

    public function lowStockAlerts(Request $request): JsonResponse
    {

        $ingredientes = Ingredient::where('restaurant_id', $request->input('restaurant_id'))
            ->where('is_active', true)
            ->whereColumn('stock', '<=', 'min_stock')
            ->orderBy('name')
            ->get()
            // Primero lo más crítico: agotado antes que rozando el mínimo.
            ->sortBy(fn($i) => (float) $i->min_stock > 0
                ? (float) $i->stock / (float) $i->min_stock
                : 0)
            ->values();

        return response()->json([
            'data'  => $ingredientes,
            'count' => $ingredientes->count(),
        ]);
    }

    public function movements(Request $request): JsonResponse
    {

        $query = InventoryMovement::with(['ingredient:id,name,unit', 'user:id,name'])
            ->where('restaurant_id', $request->input('restaurant_id'));

        if ($request->filled('ingredient_id')) {
            $query->where('ingredient_id', $request->input('ingredient_id'));
        }

        if ($request->filled('type')) {
            $query->where('type', $request->input('type'));
        }

        return response()->json(
            $query->latest()->paginate((int) $request->input('per_page', 30))
        );
    }

    /**
     * Registrar la merma de un plato entero (se cayó, se quemó, lo devolvieron).
     *
     * Descuenta su receta completa. Sin receta no hay qué descontar: se avisa
     * en vez de registrar una merma vacía que haría creer que quedó anotada.
     */
    public function wasteProduct(Request $request, Product $product): JsonResponse
    {
        abort_if($product->restaurant_id !== $request->input('restaurant_id'), 403);

        $data = $request->validate([
            'quantity' => ['required', 'integer', 'min:1', 'max:500'],
            'reason'   => ['required', 'string', 'max:60'],
        ]);

        if (!$product->productIngredients()->exists()) {
            return response()->json([
                'message' => 'Este producto no tiene receta, así que no hay ingredientes que descontar.',
            ], 422);
        }

        $movimientos = $this->inventory->wasteProduct(
            $product,
            (int) $data['quantity'],
            $data['reason'],
            $request->user()?->id,
        );

        return response()->json([
            'movements' => $movimientos,
            'cost'      => round(collect($movimientos)->sum(fn($m) => (float) $m->quantity * (float) $m->unit_cost), 2),
        ], 201);
    }

    /**
     * Lo que se perdió en merma este mes, en dinero y por motivo.
     *
     * Es la cifra que convence de anotarla: «este mes se botaron $180.000» se
     * entiende sin abrir el historial.
     */
    public function wasteSummary(Request $request): JsonResponse
    {
        $restaurant = Restaurant::findOrFail($request->input('restaurant_id'));

        // El mes en la zona del restaurante, no en UTC.
        $desde = $restaurant->localNow()->startOfMonth()->utc();

        $mermas = InventoryMovement::where('restaurant_id', $restaurant->id)
            ->where('type', 'waste')
            ->where('created_at', '>=', $desde)
            ->get(['quantity', 'unit_cost', 'reason']);

        $costo = fn($m) => (float) $m->quantity * (float) $m->unit_cost;

        return response()->json([
            'month_cost'  => round($mermas->sum($costo), 2),
            'month_count' => $mermas->count(),
            // El motivo es lo que va antes del primer « · »: así se agrupan
            // igual la merma de un ingrediente y la de un plato entero.
            'by_reason'   => $mermas
                ->groupBy(fn($m) => trim(explode(' · ', (string) ($m->reason ?: 'Sin motivo'))[0]) ?: 'Sin motivo')
                ->map(fn($grupo, $motivo) => ['reason' => $motivo, 'cost' => round($grupo->sum($costo), 2)])
                ->sortByDesc('cost')
                ->values(),
        ]);
    }

    /** Días de historia con los que se calcula el consumo diario. */
    private const DIAS_DE_HISTORIA = 28;

    /**
     * La lista de compras: qué pedir al proveedor para cubrir los próximos días.
     *
     * El consumo sale de los movimientos reales (lo que descontaron los pedidos
     * cerrados y la merma) de las últimas cuatro semanas, no de una estimación.
     * Para cubrir `days` días y no caer bajo el mínimo hace falta
     * `consumo diario × días + mínimo`; se sugiere la diferencia con lo que hay.
     * Un ingrediente sin consumo registrado solo entra si está bajo el mínimo, y
     * entonces se sugiere llevarlo al doble del mínimo: llevarlo justo al mínimo
     * dispararía la alerta con el primer plato.
     */
    public function suggestedPurchases(Request $request): JsonResponse
    {
        $data = $request->validate([
            'days' => ['nullable', 'integer', 'min:1', 'max:60'],
        ]);

        $dias       = (int) ($data['days'] ?? 7);
        $restaurant = Restaurant::findOrFail($request->input('restaurant_id'));
        $desde      = $restaurant->localNow()->subDays(self::DIAS_DE_HISTORIA)->startOfDay()->utc();

        $consumo = InventoryMovement::where('restaurant_id', $restaurant->id)
            ->whereIn('type', ['out', 'waste'])
            ->where('created_at', '>=', $desde)
            ->selectRaw('ingredient_id, SUM(quantity) as total')
            ->groupBy('ingredient_id')
            ->pluck('total', 'ingredient_id');

        $lineas = Ingredient::where('restaurant_id', $restaurant->id)
            ->where('is_active', true)
            ->orderBy('name')
            ->get()
            ->map(function (Ingredient $i) use ($consumo, $dias) {
                $stock  = (float) $i->stock;
                $minimo = (float) $i->min_stock;
                $diario = (float) ($consumo[$i->id] ?? 0) / self::DIAS_DE_HISTORIA;

                $objetivo = $diario > 0 ? $diario * $dias + $minimo : $minimo * 2;
                $comprar  = $diario > 0 || $stock < $minimo ? max(0, $objetivo - $stock) : 0;

                return [
                    'ingredient_id' => $i->id,
                    'name'          => $i->name,
                    'unit'          => $i->unit,
                    'stock'         => round($stock, 3),
                    'min_stock'     => round($minimo, 3),
                    'daily_use'     => round($diario, 3),
                    // Null sin consumo: no se sabe cuánto dura, y decir «para
                    // siempre» sería inventárselo.
                    'days_left'     => $diario > 0 ? round($stock / $diario, 1) : null,
                    'suggested'     => round($comprar, 3),
                    'cost'          => round($comprar * (float) $i->cost_per_unit, 2),
                ];
            })
            ->filter(fn($l) => $l['suggested'] > 0)
            // Lo que se acaba antes, primero; lo que no tiene consumo, al final.
            ->sortBy(fn($l) => $l['days_left'] ?? PHP_INT_MAX)
            ->values();

        return response()->json([
            'days'       => $dias,
            'history'    => self::DIAS_DE_HISTORIA,
            'items'      => $lineas,
            'total_cost' => round($lineas->sum('cost'), 2),
        ]);
    }

    /**
     * Margen de cada plato con receta, contra el costo actual de sus ingredientes.
     *
     * Un plato sale en rojo cuando sus ingredientes se comen más del precio que
     * el objetivo del restaurante (`food_cost_target`, 35 % por defecto). Como
     * cada entrada con precio actualiza el costo del ingrediente, una subida del
     * proveedor aparece aquí sola. Se sugiere el precio que devolvería el plato
     * al objetivo, redondeado hacia arriba a la centena.
     */
    public function margins(Request $request): JsonResponse
    {
        $restaurantId = $request->input('restaurant_id');

        $objetivo = (float) (RestaurantSetting::where('restaurant_id', $restaurantId)
            ->where('key_name', 'food_cost_target')
            ->value('value') ?? 35);

        $platos = Product::with('productIngredients.ingredient:id,cost_per_unit')
            ->where('restaurant_id', $restaurantId)
            ->whereHas('productIngredients')
            ->orderBy('name')
            ->get()
            ->map(function (Product $p) use ($objetivo) {
                $precio = (float) $p->price;
                $costo  = $p->productIngredients->sum(
                    fn($l) => (float) $l->quantity * (float) ($l->ingredient?->cost_per_unit ?? 0)
                );
                $porcentaje = $precio > 0 ? $costo / $precio * 100 : null;

                return [
                    'product_id'      => $p->id,
                    'name'            => $p->name,
                    'price'           => round($precio, 2),
                    'cost'            => round($costo, 2),
                    'margin'          => round($precio - $costo, 2),
                    'food_cost'       => $porcentaje !== null ? round($porcentaje, 1) : null,
                    'is_red'          => $porcentaje === null || $porcentaje > $objetivo,
                    'suggested_price' => $porcentaje !== null && $porcentaje > $objetivo
                        ? ceil($costo / ($objetivo / 100) / 100) * 100
                        : null,
                ];
            })
            // Lo que más se come el precio, primero.
            ->sortByDesc(fn($p) => $p['food_cost'] ?? PHP_INT_MAX)
            ->values();

        return response()->json([
            'target'    => $objetivo,
            'red_count' => $platos->where('is_red', true)->count(),
            'products'  => $platos,
        ]);
    }

    /**
     * Lo que vence pronto (o ya venció) y todavía queda, lo más urgente arriba.
     * Los días se cuentan en la fecha local del restaurante.
     */
    public function expiring(Request $request): JsonResponse
    {
        $data = $request->validate(['days' => ['nullable', 'integer', 'min:0', 'max:60']]);

        $restaurant = Restaurant::findOrFail($request->input('restaurant_id'));
        $hoy        = $restaurant->localNow()->startOfDay();
        $hasta      = $hoy->copy()->addDays((int) ($data['days'] ?? 3));

        $lotes = IngredientBatch::with('ingredient:id,name,unit')
            ->where('restaurant_id', $restaurant->id)
            ->where('remaining', '>', 0)
            ->whereDate('expires_on', '<=', $hasta->toDateString())
            ->orderBy('expires_on')
            ->get()
            ->map(fn(IngredientBatch $l) => [
                'id'            => $l->id,
                'ingredient_id' => $l->ingredient_id,
                'name'          => $l->ingredient?->name,
                'unit'          => $l->ingredient?->unit,
                'remaining'     => (float) $l->remaining,
                'expires_on'    => $l->expires_on->toDateString(),
                // Negativo: ya venció hace tantos días.
                // Se comparan fechas de calendario: `expires_on` no tiene hora y
                // medianoche en UTC son las siete de la tarde en Bogotá.
                'days_left'     => (int) \Illuminate\Support\Carbon::parse($hoy->toDateString())
                    ->diffInDays(\Illuminate\Support\Carbon::parse($l->expires_on->toDateString()), false),
                'value'         => round((float) $l->remaining * (float) $l->unit_cost, 2),
            ]);

        return response()->json([
            'days'        => (int) ($data['days'] ?? 3),
            'batches'     => $lotes,
            'expired'     => $lotes->where('days_left', '<', 0)->count(),
            'total_value' => round($lotes->sum('value'), 2),
        ]);
    }

    /** Tira un lote vencido: merma por lo que queda de él. */
    public function discardBatch(Request $request, IngredientBatch $batch): JsonResponse
    {
        abort_if($batch->restaurant_id !== $request->input('restaurant_id'), 403);

        if ((float) $batch->remaining <= 0) {
            return response()->json(['message' => 'De ese lote ya no queda nada.'], 422);
        }

        $movimiento = $this->inventory->discardBatch($batch, $request->user()?->id);

        return response()->json(['movement' => $movimiento], 201);
    }

    private function authorizeRestaurant(Request $request, Ingredient $ingredient): void
    {
        abort_if($ingredient->restaurant_id !== $request->input('restaurant_id'), 403);
    }
}
