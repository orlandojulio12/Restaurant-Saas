<?php

namespace App\Http\Controllers\Api\Plazoleta;

use App\Http\Controllers\Controller;
use App\Models\FoodCourt;
use App\Models\PlanRequest;
use App\Models\Subscription;
use App\Services\PlanRequestService;
use App\Services\PlanService;
use App\Services\SubscriptionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * El plan del lote, aparte del de cada local: limita cuántos locales se unen y
 * cuántas mesas compartidas hay. Mismo flujo que el restaurante: se pide aquí y
 * se aprueba desde el panel de la plataforma.
 */
class PlanController extends Controller
{
    public function __construct(
        private readonly SubscriptionService $subscriptions,
        private readonly PlanService $plans,
        private readonly PlanRequestService $requests,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $plazoleta = FoodCourt::findOrFail($request->input('food_court_id'));
        $plan      = $this->plans->foodCourtPlan($plazoleta);
        $vigente   = $this->subscriptions->vigente($plazoleta);

        return response()->json([
            'plan'         => $plan?->toPublicArray(),
            'subscription' => $vigente ? [
                'status'        => $vigente->status,
                'billing_cycle' => $vigente->billing_cycle,
                'started_at'    => $vigente->current_period_start->toDateString(),
                'expires_at'    => $vigente->current_period_end->toDateString(),
                'days_left'     => max(0, (int) now()->diffInDays($vigente->current_period_end, false)),
            ] : null,
            'is_paid' => $vigente !== null,
            'usage'   => collect(['locals', 'shared_tables'])->mapWithKeys(fn($r) => [
                $r => [
                    'used'  => $this->plans->foodCourtUsage($plazoleta, $r),
                    'limit' => $this->plans->foodCourtLimit($plazoleta, $r),
                ],
            ]),
            'available' => $this->requests->disponibles($plazoleta)
                ->map(fn($p) => $p->toPublicArray())->values(),
            'requests' => PlanRequest::where('food_court_id', $plazoleta->id)
                ->with('plan')->latest()->limit(10)->get()
                ->map(fn(PlanRequest $r) => PlanRequestService::presentar($r)),
            'history' => Subscription::where('food_court_id', $plazoleta->id)
                ->with('plan:id,name,display_name')
                ->latest('current_period_start')->limit(24)->get()
                ->map(fn(Subscription $s) => [
                    'plan'      => $s->plan?->name,
                    'status'    => $s->status,
                    'cycle'     => $s->billing_cycle,
                    'from'      => $s->current_period_start->toDateString(),
                    'to'        => $s->current_period_end->toDateString(),
                    'reference' => $s->payment_reference,
                    'amount'    => $s->amount !== null ? (float) $s->amount : null,
                ]),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plan'          => ['required', 'string'],
            'billing_cycle' => ['required', 'in:monthly,yearly'],
            'message'       => ['nullable', 'string', 'max:500'],
        ]);

        $solicitud = $this->requests->solicitar(
            FoodCourt::findOrFail($request->input('food_court_id')),
            $data['plan'],
            $data['billing_cycle'],
            $data['message'] ?? null,
            $request->user()->name,
        );

        return response()->json(PlanRequestService::presentar($solicitud), 201);
    }

    public function destroy(Request $request, PlanRequest $planRequest): JsonResponse
    {
        if ($planRequest->food_court_id !== (int) $request->input('food_court_id')) {
            abort(404);
        }

        return response()->json(PlanRequestService::presentar($this->requests->cancelar($planRequest)));
    }
}
