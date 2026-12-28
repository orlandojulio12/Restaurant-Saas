<?php

namespace App\Services;

use App\Events\TableStatusUpdated;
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
     * Si esta mesa pide código. Una mesa de plazoleta no es de ningún local, así
     * que la regla la pone el lote (`table_code_required`), no el ajuste de un
     * restaurante.
     */
    public function requiereCodigoEn(RestaurantTable $mesa): bool
    {
        if ($mesa->esDePlazoleta()) {
            return (bool) ($mesa->foodCourt?->table_code_required ?? true);
        }

        return $this->requiereCodigo($mesa->restaurant_id);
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

        // Con los pedidos ya cargados (el plano lista todas las mesas) no se
        // hace una consulta más por cada una.
        if ($reciente || ($mesa->relationLoaded('orders')
            ? $mesa->orders->whereIn('status', Order::ACTIVOS)->isNotEmpty()
            : $mesa->orders()->whereIn('status', Order::ACTIVOS)->exists())) {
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
        if (!$this->requiereCodigoEn($mesa)) {
            return null;
        }

        $clave   = $this->claveFallos($mesa);
        $bloqueo = $this->claveBloqueo($mesa);

        if (RateLimiter::tooManyAttempts($bloqueo, 1)) {
            return $this->bloqueada(RateLimiter::availableIn($bloqueo));
        }

        $vigente = $this->vigente($mesa);

        if ($vigente !== null && $code !== null && hash_equals($vigente, $code)) {
            // Acertar no limpia el contador: la carta consulta en bucle y eso
            // regalaría intentos a quien prueba desde fuera. Caducan solos.
            return null;
        }

        // Solo cuenta como intento lo que de verdad prueba un código: la carta
        // consulta la mesa en bucle, y sin escribir nada no se puede bloquear.
        // El bloqueo va en su propia clave para que dure entero desde el quinto
        // fallo: la del conteo empezó a correr con el primero.
        if ($vigente !== null && $code !== null && $code !== ''
            && RateLimiter::hit($clave, self::BLOQUEO_SEGUNDOS) >= self::INTENTOS) {
            RateLimiter::hit($bloqueo, self::BLOQUEO_SEGUNDOS);
        }

        return $this->codigoIncorrecto();
    }

    /**
     * Deja el aviso de la mesa y lo emite; false si no cambia nada.
     *
     * Solo hay un aviso pendiente por mesa y la cuenta pesa más que llamar al
     * mesero. Repetirlo no reemite ni reinicia el reloj: diez toques son un
     * aviso, no diez.
     */
    public function avisar(RestaurantTable $mesa, string $tipo): bool
    {
        $cambio = DB::transaction(function () use ($mesa, $tipo) {
            // Dos toques a la vez desde dos móviles no pueden emitir dos veces.
            $bloqueada = RestaurantTable::lockForUpdate()->findOrFail($mesa->id);

            // Quien llama sigue sentado: se renueva la sesión para que la
            // caducidad no se lleve un aviso recién hecho.
            if ($bloqueada->session_code !== null) {
                $bloqueada->update(['session_opened_at' => now()]);
            }

            $sinCambio = $bloqueada->call_type === $tipo || $bloqueada->call_type === 'bill';

            if (!$sinCambio) {
                $bloqueada->update(['call_type' => $tipo, 'called_at' => now()]);
            }

            $mesa->setRawAttributes($bloqueada->getAttributes(), true);

            return !$sinCambio;
        });

        if ($cambio) {
            event(new TableStatusUpdated($mesa));
        }

        return $cambio;
    }

    /** El mesero ya fue: se quita el aviso y los demás paneles se enteran. */
    public function atender(RestaurantTable $mesa): void
    {
        $mesa->update(['call_type' => null, 'called_at' => null]);

        event(new TableStatusUpdated($mesa));
    }

    /**
     * Cierra la sesión si a la mesa no le queda ningún pedido activo. Solo se
     * llama al cerrar un pedido (cobrarlo): anular o rechazar no echa a quien
     * sigue sentado, y de las mesas abandonadas se encarga la caducidad.
     */
    public function cerrarSiSinPedidos(?int $tableId): void
    {
        // Releída: un aviso pudo llegar mientras se cobraba.
        $mesa = $tableId ? RestaurantTable::find($tableId) : null;

        if (!$mesa || $mesa->orders()->whereIn('status', Order::ACTIVOS)->exists()) {
            return;
        }

        $this->cerrar($mesa);

        event(new TableStatusUpdated($mesa));
    }

    /** Termina la sesión: el siguiente que escanee abre la mesa de nuevo. */
    public function cerrar(RestaurantTable $mesa): void
    {
        // El siguiente grupo no hereda los fallos ni el bloqueo de este.
        RateLimiter::clear($this->claveFallos($mesa));
        RateLimiter::clear($this->claveBloqueo($mesa));

        $mesa->update([
            'session_code'      => null,
            'session_opened_at' => null,
            'call_type'         => null,
            'called_at'         => null,
        ]);
    }

    private function claveFallos(RestaurantTable $mesa): string
    {
        return "codigo-mesa:{$mesa->id}";
    }

    private function claveBloqueo(RestaurantTable $mesa): string
    {
        return "codigo-mesa-bloqueo:{$mesa->id}";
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
