<?php

use App\Models\User;
use Illuminate\Support\Facades\Broadcast;

/*
|--------------------------------------------------------------------------
| Broadcast Channels
|--------------------------------------------------------------------------
|
| Aquí se autoriza quién puede escuchar cada canal privado.
| El patrón restaurant.{restaurantId}.{scope} cubre todos los canales
| de un restaurante (kitchen, waiters, tables, admin).
|
*/

Broadcast::channel('restaurant.{restaurantId}.{scope}', function ($user, $restaurantId) {
    // Sin la comprobación, un token sin restaurant_id (el administrador del
    // lote) valdría 0 y coincidiría con cualquier id que no fuera un número.
    return $user instanceof User
        && (int) $user->restaurant_id === (int) $restaurantId;
});