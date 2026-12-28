<?php

namespace App\Services;

use App\Models\Order;
use App\Models\RestaurantSetting;

/**
 * Cuánto está tardando la cocina y si conviene el menú exprés.
 *
 * Se mide con lo que ya se guarda: cada pedido sella `confirmed_at` (o nace en
 * `created_at`) y `ready_at`. Dos cifras deciden el nivel, porque cada una ve
 * lo que la otra no: el promedio de la última hora dice cómo viene saliendo, y
 * el pedido más viejo en cola avisa antes de que el promedio se entere, que
 * solo cuenta los que ya salieron.
 *
 * El menú exprés no es automático. Esconder platos de la carta sin que nadie lo
 * decida sería desconcertante para el dueño y para la mesa que los vio hace un
 * minuto; aquí se avisa y el admin lo enciende.
 */
class CargaCocina
{
    public const NIVELES = ['normal', 'cargada', 'saturada'];

    public function estado(int $restaurantId): array
    {
        $ajustes = $this->ajustes($restaurantId);
        $umbral  = $ajustes['kitchen_alert_minutes'];

        $enCola = Order::where('restaurant_id', $restaurantId)
            ->whereIn('status', ['pending', 'preparing'])
            ->get(['id', 'status', 'created_at', 'confirmed_at']);

        $masVieja = $enCola
            ->map(fn(Order $o) => $this->minutos($o->confirmed_at ?? $o->created_at, now()))
            ->max();

        $salidos = Order::where('restaurant_id', $restaurantId)
            ->whereNotNull('ready_at')
            ->where('ready_at', '>=', now()->subHour())
            ->get(['created_at', 'confirmed_at', 'ready_at']);

        $promedio = $salidos->isEmpty()
            ? null
            : round($salidos->avg(fn(Order $o) => $this->minutos($o->confirmed_at ?? $o->created_at, $o->ready_at)), 1);

        $nivel = match (true) {
            ($promedio ?? 0) > $umbral || ($masVieja ?? 0) > $umbral * 1.5 => 'saturada',
            ($promedio ?? 0) > $umbral * 0.75 || ($masVieja ?? 0) > $umbral => 'cargada',
            default => 'normal',
        };

        return [
            'level'           => $nivel,
            'threshold'       => $umbral,
            'queue'           => $enCola->count(),
            'preparing'       => $enCola->where('status', 'preparing')->count(),
            'oldest_minutes'  => $masVieja !== null ? (int) floor($masVieja) : null,
            'avg_ready_minutes' => $promedio,
            'ready_last_hour' => $salidos->count(),
            'express'         => $ajustes['express_mode'],
            'express_max_minutes' => $ajustes['express_max_minutes'],
        ];
    }

    /**
     * Minutos máximos de preparación mientras el menú exprés está encendido, o
     * null si está apagado. Un plato con 0 minutos no dice cuánto tarda y no se
     * esconde: sería castigar a quien no rellenó el campo.
     */
    public function limiteExpreso(int $restaurantId): ?int
    {
        $ajustes = $this->ajustes($restaurantId);

        return $ajustes['express_mode'] ? $ajustes['express_max_minutes'] : null;
    }

    private function ajustes(int $restaurantId): array
    {
        $valores = RestaurantSetting::where('restaurant_id', $restaurantId)
            ->whereIn('key_name', ['kitchen_alert_minutes', 'express_mode', 'express_max_minutes'])
            ->pluck('value', 'key_name');

        return [
            'kitchen_alert_minutes' => (int) ($valores['kitchen_alert_minutes'] ?? 20),
            'express_mode'          => filter_var($valores['express_mode'] ?? '0', FILTER_VALIDATE_BOOL),
            'express_max_minutes'   => (int) ($valores['express_max_minutes'] ?? 10),
        ];
    }

    private function minutos($desde, $hasta): float
    {
        return abs($desde->diffInSeconds($hasta)) / 60;
    }
}
