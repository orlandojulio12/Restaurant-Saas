<?php

namespace App\Services;

use App\Models\FoodCourt;
use App\Models\Plan;
use App\Models\PlanRequest;
use App\Models\PlatformAdmin;
use App\Models\Restaurant;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Pedir un plan y resolver la petición.
 *
 * No hay pasarela: pedir no cobra ni cambia nada. El restaurante (o el lote)
 * paga por fuera y el administrador de la plataforma aprueba, que es lo que
 * activa el plan a través de `SubscriptionService`.
 */
class PlanRequestService
{
    public function __construct(private readonly SubscriptionService $subscriptions) {}

    /** El plan vigente; una plazoleta sin plan asignado está en el gratuito. */
    public function planActual(Restaurant|FoodCourt $titular): ?Plan
    {
        $titular->loadMissing('plan');

        return $titular->plan ?? $this->subscriptions->planPorDefecto($titular);
    }

    /** Los planes a la venta para ese tipo de cuenta, de menor a mayor. */
    public function disponibles(Restaurant|FoodCourt $titular): Collection
    {
        return Plan::where('is_active', true)
            ->where('audience', $this->subscriptions->audiencia($titular))
            ->orderBy('price_monthly')
            ->get();
    }

    public function solicitar(
        Restaurant|FoodCourt $titular,
        string $nombrePlan,
        string $ciclo,
        ?string $mensaje,
        ?string $quien,
    ): PlanRequest {
        $plan = $this->disponibles($titular)->firstWhere('name', $nombrePlan);

        if (!$plan) {
            throw ValidationException::withMessages(['plan' => 'Ese plan no está disponible.']);
        }

        // Se pide uno mayor, o se renueva el de pago que ya se tiene. Bajar de
        // plan no necesita aprobación: basta con no renovar.
        $actual  = $this->planActual($titular);

        // Durante la prueba gratis se compara con el plan al que caería: quien
        // prueba Pro puede pedir el Básico, aunque cueste menos que lo que usa.
        $vigente = $this->subscriptions->vigente($titular);

        if ($vigente?->is_trial) {
            $actual = $this->subscriptions->planPorDefecto($titular);
        }

        $precio  = (float) ($actual?->price_monthly ?? 0);
        $esMayor = (float) $plan->price_monthly > $precio;
        $renueva = $actual && $plan->id === $actual->id && $precio > 0;

        if (!$esMayor && !$renueva) {
            throw ValidationException::withMessages([
                'plan' => 'Solo puedes pedir un plan mayor al tuyo o renovar el que tienes.',
            ]);
        }

        $columna = $this->subscriptions->columna($titular);

        // Una a la vez: dos pendientes obligarían a adivinar cuál se pagó.
        if (PlanRequest::where($columna, $titular->id)->where('status', 'pending')->exists()) {
            throw ValidationException::withMessages([
                'plan' => 'Ya tienes una solicitud pendiente. Cancélala si quieres cambiarla.',
            ]);
        }

        return PlanRequest::create([
            $columna        => $titular->id,
            'plan_id'       => $plan->id,
            'billing_cycle' => $ciclo,
            'message'       => $mensaje,
            'requested_by'  => $quien,
        ])->load('plan');
    }

    public function cancelar(PlanRequest $solicitud): PlanRequest
    {
        $this->exigirPendiente($solicitud);

        $solicitud->update(['status' => 'cancelled', 'resolved_at' => now()]);

        return $solicitud->load('plan');
    }

    /**
     * Aprobar = el pago llegó. Activa el plan con el ciclo pedido.
     */
    public function aprobar(
        PlanRequest $solicitud,
        PlatformAdmin $admin,
        int $periodos = 1,
        ?string $referencia = null,
        ?float $importe = null,
        ?string $nota = null,
    ): PlanRequest {
        $this->exigirPendiente($solicitud);

        return DB::transaction(function () use ($solicitud, $admin, $periodos, $referencia, $importe, $nota) {
            $titular = $solicitud->restaurant ?? $solicitud->foodCourt;

            $suscripcion = $this->subscriptions->activate(
                $titular,
                $solicitud->plan,
                $solicitud->billing_cycle,
                $periodos,
                $referencia,
                $importe,
            );

            $solicitud->update([
                'status'          => 'approved',
                'admin_note'      => $nota,
                'resolved_by'     => $admin->id,
                'resolved_at'     => now(),
                'subscription_id' => $suscripcion->id,
            ]);

            return $solicitud->load('plan');
        });
    }

    public function rechazar(PlanRequest $solicitud, PlatformAdmin $admin, ?string $nota): PlanRequest
    {
        $this->exigirPendiente($solicitud);

        $solicitud->update([
            'status'      => 'rejected',
            'admin_note'  => $nota,
            'resolved_by' => $admin->id,
            'resolved_at' => now(),
        ]);

        return $solicitud->load('plan');
    }

    /** La forma de una solicitud en los dos paneles. */
    public static function presentar(PlanRequest $s): array
    {
        return [
            'id'            => $s->id,
            'plan'          => $s->plan?->name,
            'plan_name'     => $s->plan?->display_name,
            'billing_cycle' => $s->billing_cycle,
            'status'        => $s->status,
            'message'       => $s->message,
            'requested_by'  => $s->requested_by,
            'admin_note'    => $s->admin_note,
            'created_at'    => $s->created_at?->toIso8601String(),
            'resolved_at'   => $s->resolved_at?->toIso8601String(),
        ];
    }

    private function exigirPendiente(PlanRequest $solicitud): void
    {
        if ($solicitud->status !== 'pending') {
            throw ValidationException::withMessages(['status' => 'Esta solicitud ya fue resuelta.']);
        }
    }
}
