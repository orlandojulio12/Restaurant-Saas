<?php

namespace App\Http\Controllers\Api\Plazoleta;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\Restaurant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Los locales del lote. Son negocios independientes: su administrador ve
 * quiénes son y puede sacarlos, pero nunca sus ventas, pedidos ni caja.
 */
class LocalController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        // Columnas pedidas una a una: un campo nuevo en restaurants no puede
        // colarse solo en esta respuesta.
        $locales = Restaurant::where('food_court_id', $request->input('food_court_id'))
            ->orderBy('name')
            ->get(['id', 'name', 'slug', 'logo_url', 'brand_color', 'is_active', 'created_at']);

        return response()->json($locales);
    }

    public function destroy(Request $request, string $restaurant): JsonResponse
    {
        $plazoletaId = $request->input('food_court_id');

        // Uno de otra plazoleta responde como uno que no existe.
        $local = Restaurant::where('food_court_id', $plazoletaId)->findOrFail($restaurant);

        // Fuera del lote ya no atendería esas mesas y los pedidos quedarían
        // huérfanos, sin nadie que los cobre.
        $abiertos = Order::where('restaurant_id', $local->id)
            ->whereIn('status', Order::ACTIVOS)
            ->whereHas('table', fn($q) => $q->where('food_court_id', $plazoletaId))
            ->exists();

        if ($abiertos) {
            return response()->json(['message' => 'Ese local tiene pedidos abiertos en mesas de la plazoleta.'], 409);
        }

        $local->update(['food_court_id' => null]);

        return response()->json(null, 204);
    }
}
