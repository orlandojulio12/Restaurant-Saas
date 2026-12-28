<?php

namespace App\Http\Controllers\Api\Plataforma;

use App\Http\Controllers\Controller;
use App\Models\FoodCourt;
use App\Models\Plan;
use App\Models\PlanRequest;
use App\Models\Restaurant;
use App\Models\Subscription;
use Illuminate\Http\JsonResponse;

/** La primera pantalla del super admin: cuánto hay, cuánto entra, qué falta. */
class ResumenController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $vigentes = Subscription::with(['plan', 'restaurant:id,name,slug', 'foodCourt:id,name,slug'])
            ->whereIn('status', ['active', 'trialing'])
            // La prueba gratis no es ingreso: nadie la pagó.
            ->where('is_trial', false)
            ->where('current_period_end', '>=', now())
            ->orderBy('current_period_end')
            ->get();

        // Una por cuenta: si renovó y encadenó otro periodo, cuenta una vez.
        $porCuenta = $vigentes->unique(fn($s) => ($s->restaurant_id ? 'r' : 'p') . ($s->restaurant_id ?? $s->food_court_id));

        $recurrente = $porCuenta->sum(fn($s) => $s->billing_cycle === 'yearly'
            ? (float) $s->plan->price_yearly / 12
            : (float) $s->plan->price_monthly);

        return response()->json([
            'restaurants' => [
                'total'     => Restaurant::count(),
                'suspended' => Restaurant::where('is_active', false)->count(),
                // Probando Pro gratis: a quién conviene escribirle antes de que venza.
                'trial'     => Subscription::where('is_trial', true)
                    ->where('status', 'trialing')
                    ->where('current_period_end', '>=', now())
                    ->count(),
                'paid'      => $porCuenta->whereNotNull('restaurant_id')->count(),
                'new_30d'   => Restaurant::where('created_at', '>=', now()->subDays(30))->count(),
            ],
            'food_courts' => [
                'total'     => FoodCourt::count(),
                'suspended' => FoodCourt::where('is_active', false)->count(),
                'paid'      => $porCuenta->whereNotNull('food_court_id')->count(),
            ],
            'pending_requests' => PlanRequest::where('status', 'pending')->count(),
            'income_month'     => (float) Subscription::where('created_at', '>=', now()->startOfMonth())->sum('amount'),
            'recurring_month'  => round($recurrente, 2),
            'by_plan' => Plan::withCount('restaurants')
                ->orderBy('audience')->orderBy('price_monthly')->get()
                ->map(fn(Plan $p) => [
                    'name'         => $p->name,
                    'display_name' => $p->display_name,
                    'audience'     => $p->audience,
                    'count'        => $p->audience === 'food_court'
                        ? $this->plazoletasEnPlan($p)
                        : $p->restaurants_count,
                ]),
            'expiring' => $porCuenta
                ->filter(fn($s) => $s->current_period_end->lte(now()->addDays(7)))
                ->map(fn($s) => [
                    'type'       => $s->restaurant_id ? 'restaurant' : 'food_court',
                    'id'         => $s->restaurant_id ?? $s->food_court_id,
                    'name'       => $s->restaurant?->name ?? $s->foodCourt?->name,
                    'plan_name'  => $s->plan->display_name,
                    'expires_at' => $s->current_period_end->toDateString(),
                ])->values(),
        ]);
    }

    private function plazoletasEnPlan(Plan $plan): int
    {
        $query = FoodCourt::query();

        // Sin plan asignado cuenta como el gratuito de plazoleta.
        return $plan->name === \App\Services\SubscriptionService::PLAN_POR_DEFECTO_PLAZOLETA
            ? $query->where(fn($q) => $q->where('plan_id', $plan->id)->orWhereNull('plan_id'))->count()
            : $query->where('plan_id', $plan->id)->count();
    }
}
