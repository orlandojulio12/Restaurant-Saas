<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RestaurantScope
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        // auth:sanctum acepta el token de cualquier modelo. Uno sin
        // restaurant_id mezclaría un nulo, y ese nulo coincidiría con el de las
        // mesas de plazoleta: aquí solo pasa el personal de un restaurante.
        if (!$user instanceof User) {
            return response()->json(['message' => 'Esta sesión no es de un restaurante.'], 403);
        }

        $request->merge(['restaurant_id' => $user->restaurant_id]);

        return $next($request);
    }
}
