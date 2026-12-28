<?php

namespace App\Http\Middleware;

use App\Models\PlatformAdmin;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class PlatformScope
{
    /**
     * Solo deja pasar al administrador de la plataforma. auth:sanctum acepta el
     * token de cualquier modelo, así que sin esto el de un restaurante entraría.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $admin = $request->user();

        if (!$admin instanceof PlatformAdmin || !$admin->is_active) {
            return response()->json(['message' => 'Esta sesión no es de la plataforma.'], 403);
        }

        return $next($request);
    }
}
