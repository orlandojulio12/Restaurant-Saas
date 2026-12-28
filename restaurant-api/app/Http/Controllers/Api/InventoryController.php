<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Ingredient;
use App\Models\InventoryMovement;
use App\Models\Product;
use App\Models\Restaurant;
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
        ]);

        $movimiento = $this->inventory->registerMovement(
            ingredient: $ingredient,
            type:       $data['type'],
            quantity:   isset($data['quantity'])  ? (float) $data['quantity']  : null,
            newStock:   isset($data['new_stock']) ? (float) $data['new_stock'] : null,
            reason:     $data['reason'] ?? null,
            unitCost:   isset($data['unit_cost']) ? (float) $data['unit_cost'] : null,
            userId:     $request->user()?->id,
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

    private function authorizeRestaurant(Request $request, Ingredient $ingredient): void
    {
        abort_if($ingredient->restaurant_id !== $request->input('restaurant_id'), 403);
    }
}
