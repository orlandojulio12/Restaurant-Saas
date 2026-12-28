<?php

namespace App\Http\Controllers\Api\Plataforma;

use App\Http\Controllers\Controller;
use App\Models\FoodCourt;
use App\Models\Plan;
use App\Models\PlanRequest;
use App\Models\Restaurant;
use App\Models\Subscription;
use App\Models\User;
use App\Services\PlanRequestService;
use App\Services\PlanService;
use App\Services\SubscriptionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Restaurantes y plazoletas vistos desde la plataforma: listarlos, ver su
 * detalle, cambiarles el plan a mano y suspenderlos.
 *
 * No muestra ventas en detalle ni pedidos de nadie: el volumen sirve para saber
 * quién usa el producto, no para leer el negocio de cada cliente.
 */
class CuentaController extends Controller
{
    public function __construct(
        private readonly SubscriptionService $subscriptions,
        private readonly PlanService $plans,
        private readonly PlanRequestService $requests,
    ) {}

    // ── Restaurantes ────────────────────────────────────────────────────────

    public function restaurantes(Request $request): JsonResponse
    {
        $query = Restaurant::with(['plan', 'foodCourt:id,name'])
            ->withCount([
                'users',
                'orders as orders_30d' => fn($q) => $q->where('created_at', '>=', now()->subDays(30)),
            ])
            ->latest();

        $this->filtrar($query, $request);

        if ($request->filled('plan')) {
            $query->whereHas('plan', fn($q) => $q->where('name', $request->query('plan')));
        }

        $pagina = $query->paginate(20);

        return response()->json([
            'data' => collect($pagina->items())->map(fn(Restaurant $r) => $this->fila($r)),
            'meta' => ['current_page' => $pagina->currentPage(), 'last_page' => $pagina->lastPage(), 'total' => $pagina->total()],
        ]);
    }

    public function restaurante(Restaurant $restaurant): JsonResponse
    {
        $restaurant->load(['plan', 'foodCourt:id,name'])->loadCount([
            'users',
            'orders as orders_30d' => fn($q) => $q->where('created_at', '>=', now()->subDays(30)),
        ]);

        return response()->json([
            ...$this->fila($restaurant),
            'phone'    => $restaurant->phone,
            'address'  => $restaurant->address,
            'currency' => $restaurant->currency,
            'timezone' => $restaurant->timezone,
            'admins'   => User::where('restaurant_id', $restaurant->id)->where('role', 'admin')
                ->get(['name', 'email', 'last_login_at'])
                ->map(fn($u) => ['name' => $u->name, 'email' => $u->email, 'last_login_at' => $u->last_login_at?->toIso8601String()]),
            'usage' => collect(['tables', 'products', 'daily_orders'])->mapWithKeys(fn($r) => [
                $r => ['used' => $this->plans->usageFor($restaurant, $r), 'limit' => $this->plans->limitFor($restaurant, $r)],
            ]),
            'history'  => $this->historial('restaurant_id', $restaurant->id),
            'requests' => $this->solicitudes('restaurant_id', $restaurant->id),
        ]);
    }

    // ── Plazoletas ──────────────────────────────────────────────────────────

    public function plazoletas(Request $request): JsonResponse
    {
        $query = FoodCourt::with('plan')->withCount(['restaurants', 'tables'])->latest();

        $this->filtrar($query, $request);

        $pagina = $query->paginate(20);

        return response()->json([
            'data' => collect($pagina->items())->map(fn(FoodCourt $p) => $this->filaPlazoleta($p)),
            'meta' => ['current_page' => $pagina->currentPage(), 'last_page' => $pagina->lastPage(), 'total' => $pagina->total()],
        ]);
    }

    public function plazoleta(FoodCourt $foodCourt): JsonResponse
    {
        $foodCourt->load('plan')->loadCount(['restaurants', 'tables']);

        return response()->json([
            ...$this->filaPlazoleta($foodCourt),
            'address'  => $foodCourt->address,
            'currency' => $foodCourt->currency,
            'timezone' => $foodCourt->timezone,
            'admins'   => $foodCourt->admins()->get(['name', 'email', 'last_login_at'])
                ->map(fn($u) => ['name' => $u->name, 'email' => $u->email, 'last_login_at' => $u->last_login_at?->toIso8601String()]),
            'restaurants' => $foodCourt->restaurants()->with('plan')->get()
                ->map(fn(Restaurant $r) => ['id' => $r->id, 'name' => $r->name, 'plan_name' => $r->plan?->display_name, 'is_active' => $r->is_active]),
            'usage'    => collect(['locals', 'shared_tables'])->mapWithKeys(fn($r) => [
                $r => ['used' => $this->plans->foodCourtUsage($foodCourt, $r), 'limit' => $this->plans->foodCourtLimit($foodCourt, $r)],
            ]),
            'history'  => $this->historial('food_court_id', $foodCourt->id),
            'requests' => $this->solicitudes('food_court_id', $foodCourt->id),
        ]);
    }

    // ── Acciones ────────────────────────────────────────────────────────────

    public function planRestaurante(Request $request, Restaurant $restaurant): JsonResponse
    {
        $this->asignarPlan($request, $restaurant);

        return $this->restaurante($restaurant->fresh());
    }

    public function planPlazoleta(Request $request, FoodCourt $foodCourt): JsonResponse
    {
        $this->asignarPlan($request, $foodCourt);

        return $this->plazoleta($foodCourt->fresh());
    }

    public function estadoRestaurante(Request $request, Restaurant $restaurant): JsonResponse
    {
        $restaurant->update(['is_active' => $request->validate(['is_active' => 'required|boolean'])['is_active']]);

        return $this->restaurante($restaurant->fresh());
    }

    public function estadoPlazoleta(Request $request, FoodCourt $foodCourt): JsonResponse
    {
        $foodCourt->update(['is_active' => $request->validate(['is_active' => 'required|boolean'])['is_active']]);

        return $this->plazoleta($foodCourt->fresh());
    }

    /**
     * Cambiar el plan a mano: el pago llegó sin solicitud previa, o hay que
     * corregir algo. Pasar al gratuito da de baja lo vigente.
     */
    private function asignarPlan(Request $request, Restaurant|FoodCourt $titular): void
    {
        $data = $request->validate([
            'plan'          => ['required', 'string'],
            'billing_cycle' => ['nullable', 'in:monthly,yearly'],
            'periods'       => ['nullable', 'integer', 'min:1', 'max:36'],
            'reference'     => ['nullable', 'string', 'max:255'],
            'amount'        => ['nullable', 'numeric', 'min:0'],
        ]);

        $plan = Plan::where('name', $data['plan'])
            ->where('audience', $this->subscriptions->audiencia($titular))
            ->first();

        if (!$plan) {
            throw ValidationException::withMessages(['plan' => 'Ese plan no es para este tipo de cuenta.']);
        }

        if ($plan->id === $this->subscriptions->planPorDefecto($titular)?->id) {
            $this->subscriptions->cancel($titular);
            $titular->update(['plan_id' => $plan->id]);

            return;
        }

        $this->subscriptions->activate(
            $titular,
            $plan,
            $data['billing_cycle'] ?? 'monthly',
            $data['periods'] ?? 1,
            $data['reference'] ?? null,
            isset($data['amount']) ? (float) $data['amount'] : null,
        );
    }

    // ── Piezas ──────────────────────────────────────────────────────────────

    private function filtrar($query, Request $request): void
    {
        if ($request->filled('buscar')) {
            $texto = '%' . $request->query('buscar') . '%';
            $query->where(fn($q) => $q->where('name', 'like', $texto)
                ->orWhere('slug', 'like', $texto)
                ->orWhere('city', 'like', $texto));
        }

        if ($request->query('estado') === 'suspendidos') {
            $query->where('is_active', false);
        } elseif ($request->query('estado') === 'activos') {
            $query->where('is_active', true);
        }
    }

    private function fila(Restaurant $r): array
    {
        $vigente = $this->subscriptions->vigente($r);

        return [
            'id'          => $r->id,
            'name'        => $r->name,
            'slug'        => $r->slug,
            'city'        => $r->city,
            'logo_url'    => $r->logo_url,
            'is_active'   => (bool) $r->is_active,
            'created_at'  => $r->created_at?->toIso8601String(),
            'plan'        => $r->plan?->name,
            'plan_name'   => $r->plan?->display_name,
            'food_court'  => $r->foodCourt?->name,
            'expires_at'  => $vigente?->current_period_end->toDateString(),
            'is_trial'    => (bool) $vigente?->is_trial,
            'staff'       => (int) ($r->users_count ?? 0),
            'orders_30d'  => (int) ($r->orders_30d ?? 0),
            'pending_request' => PlanRequest::where('restaurant_id', $r->id)->where('status', 'pending')->exists(),
        ];
    }

    private function filaPlazoleta(FoodCourt $p): array
    {
        $vigente = $this->subscriptions->vigente($p);
        $plan    = $this->plans->foodCourtPlan($p);

        return [
            'id'          => $p->id,
            'name'        => $p->name,
            'slug'        => $p->slug,
            'city'        => $p->city,
            'logo_url'    => $p->logo_url,
            'is_active'   => (bool) $p->is_active,
            'created_at'  => $p->created_at?->toIso8601String(),
            'plan'        => $plan?->name,
            'plan_name'   => $plan?->display_name,
            'expires_at'  => $vigente?->current_period_end->toDateString(),
            'locals'      => (int) ($p->restaurants_count ?? 0),
            'tables'      => (int) ($p->tables_count ?? 0),
            'pending_request' => PlanRequest::where('food_court_id', $p->id)->where('status', 'pending')->exists(),
        ];
    }

    private function historial(string $columna, int $id)
    {
        return Subscription::where($columna, $id)->with('plan:id,name,display_name')
            ->latest('current_period_start')->limit(24)->get()
            ->map(fn(Subscription $s) => [
                'id'        => $s->id,
                'plan_name' => $s->plan?->display_name,
                'status'    => $s->status,
                'is_trial'  => (bool) $s->is_trial,
                'cycle'     => $s->billing_cycle,
                'from'      => $s->current_period_start->toDateString(),
                'to'        => $s->current_period_end->toDateString(),
                'reference' => $s->payment_reference,
                'amount'    => $s->amount !== null ? (float) $s->amount : null,
            ]);
    }

    private function solicitudes(string $columna, int $id)
    {
        return PlanRequest::where($columna, $id)->with('plan')->latest()->limit(10)->get()
            ->map(fn(PlanRequest $r) => PlanRequestService::presentar($r));
    }
}
