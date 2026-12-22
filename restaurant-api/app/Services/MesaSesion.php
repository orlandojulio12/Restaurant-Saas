<?php

namespace App\Services;

use App\Models\Order;
use App\Models\RestaurantSetting;
use App\Models\RestaurantTable;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

/**
 * La sesión de una mesa: el código de 4 cifras que demuestra que alguien está
 * sentado, y no pidiendo desde fuera con una foto del QR.
 */
class MesaSesion
{
    /** Un código sin pedidos activos deja de valer pasado este tiempo. */
    private const MINUTOS_SIN_PEDIDOS = 30;

    private const INTENTOS = 5;

    private const BLOQUEO_SEGUNDOS = 300;

    public function requiereCodigo(int $restaurantId): bool
    {
        $valor = RestaurantSetting::where('restaurant_id', $restaurantId)
            ->where('key_name', 'qr_table_code')
            ->value('value');

        // Activado por defecto, igual que en SettingsController.
        return $valor === null || filter_var($valor, FILTER_VALIDATE_BOOL);
    }

    /**
     * El código en vigor, o null. La caducidad es perezosa: se limpia aquí, al
     * consultarlo, y no con una tarea programada.
     */
    public function vigente(RestaurantTable $mesa): ?string
    {
        if ($mesa->session_code === null) {
            return null;
        }

        $reciente = $mesa->session_opened_at?->gt(now()->subMinutes(self::MINUTOS_SIN_PEDIDOS));

        if ($reciente || $mesa->orders()->whereIn('status', Order::ACTIVOS)->exists()) {
            return $mesa->session_code;
        }

        $this->cerrar($mesa);

        return null;
    }

    /** Genera el código de una mesa libre; null si ya está abierta. */
    public function abrir(RestaurantTable $mesa): ?string
    {
        return DB::transaction(function () use ($mesa) {
            // Dos móviles escaneando a la vez no pueden llevarse cada uno su
            // código: el segundo pisaría el del primero.
            $bloqueada = RestaurantTable::lockForUpdate()->findOrFail($mesa->id);

            if ($this->vigente($bloqueada) !== null) {
                return null;
            }

            $codigo = str_pad((string) random_int(0, 9999), 4, '0', STR_PAD_LEFT);

            $bloqueada->update(['session_code' => $codigo, 'session_opened_at' => now()]);
            $mesa->setRawAttributes($bloqueada->getAttributes(), true);

            return $codigo;
        });
    }

    /**
     * Null si se puede pasar; si no, la respuesta de error que hay que devolver.
     *
     * El freno es por mesa y no por IP: 10.000 combinaciones se prueban rápido
     * rotando direcciones.
     */
    public function verificar(RestaurantTable $mesa, ?string $code): ?JsonResponse
    {
        if (!$this->requiereCodigo($mesa->restaurant_id)) {
            return null;
        }

        $clave   = "codigo-mesa:{$mesa->id}";
        $bloqueo = "codigo-mesa-bloqueo:{$mesa->id}";

        if (RateLimiter::tooManyAttempts($bloqueo, 1)) {
            return $this->bloqueada(RateLimiter::availableIn($bloqueo));
        }

        $vigente = $this->vigente($mesa);

        // Solo cuenta como intento lo que de verdad prueba un código: la carta
        // consulta la mesa en bucle, y sin escribir nada no se puede bloquear.
        if ($vigente === null || $code === null || $code === '') {
            return $this->codigoIncorrecto();
        }

        // El intento se apunta antes de comparar: mirar primero y contar
        // después dejaría colar una ráfaga de pruebas en paralelo.
        $intento = RateLimiter::hit($clave, self::BLOQUEO_SEGUNDOS);

        if ($intento > self::INTENTOS) {
            return $this->bloqueada(RateLimiter::availableIn($clave));
        }

        if (hash_equals($vigente, $code)) {
            RateLimiter::clear($clave);

            return null;
        }

        // El bloqueo va en su propia clave para que dure entero desde el último
        // fallo: la del conteo empezó a correr con el primero.
        if ($intento === self::INTENTOS) {
            RateLimiter::hit($bloqueo, self::BLOQUEO_SEGUNDOS);
        }

        return $this->codigoIncorrecto();
    }

    /** Termina la sesión: el siguiente que escanee abre la mesa de nuevo. */
    public function cerrar(RestaurantTable $mesa): void
    {
        $mesa->update([
            'session_code'      => null,
            'session_opened_at' => null,
            'call_type'         => null,
            'called_at'         => null,
        ]);
    }

    private function codigoIncorrecto(): JsonResponse
    {
        return response()->json([
            'error'   => 'codigo_mesa',
            'message' => 'El código de la mesa no es correcto.',
        ], 403);
    }

    private function bloqueada(int $segundos): JsonResponse
    {
        return response()->json([
            'error'       => 'codigo_bloqueado',
            'message'     => 'Demasiados intentos con el código de la mesa. Espera unos minutos.',
            'retry_after' => $segundos,
        ], 429);
    }
}
