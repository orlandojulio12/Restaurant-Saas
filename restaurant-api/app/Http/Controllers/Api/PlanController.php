<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Plan;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PlanController extends Controller
{
    /**
     * Los planes a la venta. Público: la portada lee de aquí los precios, así
     * que cambiarlos en el panel de la plataforma los cambia en todas partes.
     */
    public function index(Request $request): JsonResponse
    {
        // `?para=food_court` da los de plazoleta; por defecto, los de restaurante.
        $para = $request->query('para') === 'food_court' ? 'food_court' : 'restaurant';

        return response()->json(
            Plan::where('is_active', true)
                ->where('audience', $para)
                ->orderBy('price_monthly')
                ->get()
                ->map(fn(Plan $p) => $p->toPublicArray())
        );
    }
}
