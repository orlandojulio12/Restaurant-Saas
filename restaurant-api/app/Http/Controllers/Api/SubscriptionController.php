<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Restaurant;
use App\Models\Subscription;
use App\Models\PlanRequest;
use App\Services\PlanRequestService;
use App\Services\PlanService;
use App\Services\SubscriptionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SubscriptionController extends Controller
{
    public function __construct(
        private readonly SubscriptionService $subscriptions,
        private readonly PlanService $plans,
    ) {}

    /**
     * Estado de la suscripción del restaurante y su historial de pagos.
     *
     * No hay cobro por API: el restaurante pide un plan (`plan-requests`), paga
     * por fuera y el administrador de la plataforma lo activa.
     */
    public function show(Request $request): JsonResponse
    {
        $restaurant = Restaurant::with('plan')->findOrFail($request->input('restaurant_id'));
        $vigente    = $this->subscriptions->vigente($restaurant);

        return response()->json([
            'plan' => $restaurant->plan->toPublicArray(),
            'subscription' => $vigente ? [
                'status'        => $vigente->status,
                'is_trial'      => (bool) $vigente->is_trial,
                'billing_cycle' => $vigente->billing_cycle,
                'started_at'    => $vigente->current_period_start->toDateString(),
                'expires_at'    => $vigente->current_period_end->toDateString(),
                'days_left'     => max(0, (int) now()->diffInDays($vigente->current_period_end, false)),
            ] : null,
            // Sin suscripción vigente el restaurante está en el plan gratuito, y
            // la prueba gratis tampoco es un pago.
            'is_paid' => $vigente !== null && !$vigente->is_trial,
            'history' => Subscription::where('restaurant_id', $restaurant->id)
                ->with('plan:id,name,display_name')
                ->latest('current_period_start')
                ->limit(24)
                ->get()
                ->map(fn(Subscription $s) => [
                    'plan'       => $s->plan?->name,
                    'status'     => $s->status,
                    'is_trial'   => (bool) $s->is_trial,
                    'cycle'      => $s->billing_cycle,
                    'from'       => $s->current_period_start->toDateString(),
                    'to'         => $s->current_period_end->toDateString(),
                    'reference'  => $s->payment_reference,
                    'amount'     => $s->amount !== null ? (float) $s->amount : null,
                ]),
            // Cuánto lleva gastado de cada cupo, para que sepa por qué subir.
            'usage' => collect(['tables', 'products', 'daily_orders'])->mapWithKeys(fn($r) => [
                $r => ['used' => $this->plans->usageFor($restaurant, $r), 'limit' => $this->plans->limitFor($restaurant, $r)],
            ]),
            // Lo que puede pedir: los planes de restaurante a la venta.
            'available' => app(PlanRequestService::class)->disponibles($restaurant)
                ->map(fn($p) => $p->toPublicArray())->values(),
            'requests' => PlanRequest::where('restaurant_id', $restaurant->id)
                ->with('plan')
                ->latest()
                ->limit(10)
                ->get()
                ->map(fn(PlanRequest $r) => PlanRequestService::presentar($r)),
        ]);
    }
}
