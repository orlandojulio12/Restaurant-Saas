<?php

namespace App\Http\Middleware;

use App\Models\FoodCourtAdmin;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class FoodCourtScope
{
    /**
     * El gemelo de restaurant.scope para el administrador del lote: la plazoleta
     * sale del token, nunca de la petición.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $admin = $request->user();

        if (!$admin instanceof FoodCourtAdmin || !$admin->is_active) {
            return response()->json(['message' => 'Esta sesión no es de una plazoleta.'], 403);
        }

        if ($admin->foodCourt && !$admin->foodCourt->is_active) {
            return response()->json([
                'message' => 'Esta plazoleta está suspendida. Escríbenos para reactivarla.',
                'code'    => 'food_court_suspended',
            ], 403);
        }

        $request->merge(['food_court_id' => $admin->food_court_id]);

        return $next($request);
    }
}
