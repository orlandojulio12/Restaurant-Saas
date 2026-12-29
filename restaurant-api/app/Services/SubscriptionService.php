<?php

namespace App\Services;

use App\Models\FoodCourt;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\Subscription;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Suscripciones con cobro manual, de un restaurante o de una plazoleta.
 *
 * No hay pasarela: el restaurante paga por fuera (transferencia, Nequi) y se
 * registra aquí el pago con `php artisan subscription:activate`. El plan del
 * restaurante es la fuente de verdad de límites y funciones; la suscripción es
 * el registro comercial de qué se pagó, cuándo y hasta cuándo.
 */
class SubscriptionService
{
    /** Plan al que cae un restaurante cuando se le vence lo pagado. */
    public const PLAN_POR_DEFECTO = 'free';

    /** Y la plazoleta, que tiene sus propios planes. */
    public const PLAN_POR_DEFECTO_PLAZOLETA = 'plazoleta_free';

    /** La prueba gratis con la que arranca todo restaurante nuevo. */
    public const PLAN_DE_PRUEBA = 'pro';

    public const DIAS_DE_PRUEBA = 14;

    /**
     * Registra un pago y deja el plan activo hasta el fin del periodo.
     *
     * Si ya tiene una suscripción vigente, el periodo nuevo **encadena** con la
     * anterior en vez de empezar hoy: renovar antes de tiempo no debe costarle
     * al cliente los días que aún no ha consumido.
     */
    public function activate(
        Restaurant|FoodCourt $restaurant,
        Plan $plan,
        string $cycle = 'monthly',
        int $periods = 1,
        ?string $reference = null,
        ?float $amount = null,
    ): Subscription {
        if (($plan->audience ?? 'restaurant') !== $this->audiencia($restaurant)) {
            throw new \InvalidArgumentException('Ese plan no es para este tipo de cuenta.');
        }

        return DB::transaction(function () use ($restaurant, $plan, $cycle, $periods, $reference, $amount) {
            $vigente = $this->vigente($restaurant);

            $inicio = $vigente && $vigente->plan_id === $plan->id
                ? $vigente->current_period_end->copy()
                : $restaurant->localNow();

            // Cambiar de plan reemplaza lo vigente: si se quedara activo, habría
            // dos periodos vivos a la vez y `vigente()` podría devolver el viejo
            // —con el mismo final, al renovar no se encadenaría con el nuevo—.
            if (!$vigente || $vigente->plan_id !== $plan->id) {
                Subscription::where($this->columna($restaurant), $restaurant->id)
                    ->whereIn('status', ['active', 'trialing'])
                    ->where('current_period_end', '>=', now())
                    ->update(['status' => 'cancelled', 'cancelled_at' => now()]);
            }

            $fin = $inicio->copy();

            for ($i = 0; $i < $periods; $i++) {
                $cycle === 'yearly' ? $fin->addYear() : $fin->addMonthNoOverflow();
            }

            // Hasta el final del día local: que no venza a las 3 de la mañana.
            $fin->endOfDay();

            // Cada activación deja su propia fila: así queda el historial de
            // pagos recibidos, que es justo lo que hace falta cobrando a mano.
            $suscripcion = Subscription::create([
                $this->columna($restaurant) => $restaurant->id,
                'plan_id'              => $plan->id,
                'status'               => 'active',
                'billing_cycle'        => $cycle,
                'current_period_start' => $inicio,
                'current_period_end'   => $fin,
                'payment_reference'    => $reference,
                // Sin importe explícito, el precio del plan en ese momento: los
                // precios pueden cambiar después y el historial no debe moverse.
                'amount'               => $amount ?? $this->precio($plan, $cycle) * $periods,
            ]);

            $restaurant->update(['plan_id' => $plan->id]);

            return $suscripcion;
        });
    }

    /**
     * Abre la prueba gratis: el plan Pro durante 14 días, sin pagar nada.
     *
     * Quien se registra tiene que ver el inventario, los reportes y las
     * finanzas funcionando con su propio local antes de decidir si paga; con el
     * plan gratis no los ve nunca. Al vencer cae al gratuito como cualquier
     * periodo, con `subscriptions:expire`.
     *
     * Queda como una suscripción más, marcada `is_trial` y con importe cero,
     * para que no cuente como pago ni como ingreso. Pagar durante la prueba el
     * mismo plan encadena tras ella, así que no se pierden los días que quedan.
     */
    public function iniciarPrueba(Restaurant $restaurant): ?Subscription
    {
        $plan = Plan::where('name', self::PLAN_DE_PRUEBA)
            ->where('audience', 'restaurant')
            ->where('is_active', true)
            ->first();

        // Sin plan de prueba a la venta el restaurante se queda en el gratuito:
        // registrarse no puede fallar por esto.
        if (!$plan) {
            return null;
        }

        return DB::transaction(function () use ($restaurant, $plan) {
            $inicio = $restaurant->localNow();

            $suscripcion = Subscription::create([
                'restaurant_id'        => $restaurant->id,
                'plan_id'              => $plan->id,
                'status'               => 'trialing',
                'is_trial'             => true,
                'billing_cycle'        => 'monthly',
                'current_period_start' => $inicio,
                'current_period_end'   => $inicio->copy()->addDays(self::DIAS_DE_PRUEBA)->endOfDay(),
                'amount'               => 0,
            ]);

            $restaurant->update(['plan_id' => $plan->id]);

            return $suscripcion;
        });
    }

    /**
     * Da de baja lo vigente y devuelve el restaurante al plan gratuito.
     */
    public function cancel(Restaurant|FoodCourt $restaurant): ?Subscription
    {
        $vigente = $this->vigente($restaurant);

        if (!$vigente) {
            return null;
        }

        return DB::transaction(function () use ($restaurant, $vigente) {
            // Todos los periodos vivos, no solo el último: un periodo encadenado
            // por delante seguiría dando el plan de pago.
            Subscription::where($this->columna($restaurant), $restaurant->id)
                ->whereIn('status', ['active', 'trialing'])
                ->where('current_period_end', '>=', now())
                ->update(['status' => 'cancelled', 'cancelled_at' => now()]);

            $vigente->refresh();

            $this->degradar($restaurant);

            return $vigente;
        });
    }

    /**
     * Vence lo que ya pasó de fecha y devuelve esos restaurantes al plan
     * gratuito. Lo ejecuta a diario `subscriptions:expire`.
     *
     * @return array{expiradas: int, restaurantes: string[]}
     */
    public function expireOverdue(): array
    {
        $vencidas = Subscription::with(['restaurant', 'foodCourt'])
            ->whereIn('status', ['active', 'trialing'])
            ->where('current_period_end', '<', now())
            ->get();

        $degradados = [];

        foreach ($vencidas as $suscripcion) {
            DB::transaction(function () use ($suscripcion, &$degradados) {
                $suscripcion->update(['status' => 'expired']);

                $restaurant = $suscripcion->restaurant ?? $suscripcion->foodCourt;

                if (!$restaurant) {
                    return;
                }

                // Solo se degrada si no tiene otra suscripción todavía vigente:
                // puede haber renovado y encadenado un periodo nuevo.
                if ($this->vigente($restaurant)) {
                    return;
                }

                $this->degradar($restaurant);
                $degradados[] = $restaurant->slug;
            });
        }

        if ($degradados) {
            Log::info('Suscripciones vencidas.', ['restaurantes' => $degradados]);
        }

        return ['expiradas' => $vencidas->count(), 'restaurantes' => $degradados];
    }

    /**
     * Suscripción que cubre el momento actual, si la hay.
     */
    public function vigente(Restaurant|FoodCourt $restaurant): ?Subscription
    {
        return Subscription::where($this->columna($restaurant), $restaurant->id)
            ->whereIn('status', ['active', 'trialing'])
            ->where('current_period_end', '>=', now())
            ->latest('current_period_end')
            ->first();
    }

    /** Lo que cuesta un periodo del plan en ese ciclo. */
    public function precio(Plan $plan, string $cycle): float
    {
        return (float) ($cycle === 'yearly' ? $plan->price_yearly : $plan->price_monthly);
    }

    /** El plan gratuito al que cae cada tipo de cuenta. */
    public function planPorDefecto(Restaurant|FoodCourt $titular): ?Plan
    {
        return Plan::where('name', $titular instanceof FoodCourt
            ? self::PLAN_POR_DEFECTO_PLAZOLETA
            : self::PLAN_POR_DEFECTO)->first();
    }

    public function audiencia(Restaurant|FoodCourt $titular): string
    {
        return $titular instanceof FoodCourt ? 'food_court' : 'restaurant';
    }

    public function columna(Restaurant|FoodCourt $titular): string
    {
        return $titular instanceof FoodCourt ? 'food_court_id' : 'restaurant_id';
    }

    private function degradar(Restaurant|FoodCourt $restaurant): void
    {
        $gratuito = $this->planPorDefecto($restaurant);

        if ($gratuito) {
            $restaurant->update(['plan_id' => $gratuito->id]);
        }
    }
}
