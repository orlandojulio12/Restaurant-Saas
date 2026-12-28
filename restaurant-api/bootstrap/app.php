<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        channels: __DIR__.'/../routes/channels.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Desplegado, las peticiones llegan por Traefik y nginx: sin esto
        // Laravel vería http y la IP del proxy en vez de las del cliente.
        $middleware->trustProxies(at: '*');

        $middleware->alias([
            'sanctum'          => \Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful::class,
            // El rol se resuelve contra la columna users.role, no contra spatie/permission
            // (User no usa el trait HasRoles y no hay filas en model_has_roles).
            'role'             => \App\Http\Middleware\EnsureUserRole::class,
            'restaurant.scope' => \App\Http\Middleware\RestaurantScope::class,
            'food_court.scope' => \App\Http\Middleware\FoodCourtScope::class,
            'platform.scope'   => \App\Http\Middleware\PlatformScope::class,
            'plan.feature'     => \App\Http\Middleware\EnsurePlanFeature::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        //
    })->create();
