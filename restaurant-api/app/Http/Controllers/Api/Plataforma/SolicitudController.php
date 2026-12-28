<?php

namespace App\Http\Controllers\Api\Plataforma;

use App\Http\Controllers\Controller;
use App\Models\PlanRequest;
use App\Services\PlanRequestService;
use App\Services\SubscriptionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Las solicitudes de plan de restaurantes y plazoletas. Aprobar es decir «el
 * pago llegó»: activa el plan. Rechazar deja una nota que el cliente ve.
 */
class SolicitudController extends Controller
{
    public function __construct(
        private readonly PlanRequestService $requests,
        private readonly SubscriptionService $subscriptions,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $estado = $request->query('estado', 'pending');

        $query = PlanRequest::with(['plan', 'restaurant:id,name,slug', 'foodCourt:id,name,slug'])->latest();

        if ($estado !== 'todas') {
            $query->where('status', $estado);
        }

        $pagina = $query->paginate(25);

        return response()->json([
            'data' => collect($pagina->items())->map(fn(PlanRequest $s) => $this->fila($s)),
            'meta' => ['current_page' => $pagina->currentPage(), 'last_page' => $pagina->lastPage(), 'total' => $pagina->total()],
        ]);
    }

    public function aprobar(Request $request, PlanRequest $planRequest): JsonResponse
    {
        $data = $request->validate([
            'periods'    => ['nullable', 'integer', 'min:1', 'max:36'],
            'reference'  => ['nullable', 'string', 'max:255'],
            'amount'     => ['nullable', 'numeric', 'min:0'],
            'admin_note' => ['nullable', 'string', 'max:500'],
        ]);

        $solicitud = $this->requests->aprobar(
            $planRequest,
            $request->user(),
            $data['periods'] ?? 1,
            $data['reference'] ?? null,
            isset($data['amount']) ? (float) $data['amount'] : null,
            $data['admin_note'] ?? null,
        );

        return response()->json($this->fila($solicitud->load(['restaurant', 'foodCourt'])));
    }

    public function rechazar(Request $request, PlanRequest $planRequest): JsonResponse
    {
        $data = $request->validate(['admin_note' => ['nullable', 'string', 'max:500']]);

        $solicitud = $this->requests->rechazar($planRequest, $request->user(), $data['admin_note'] ?? null);

        return response()->json($this->fila($solicitud->load(['restaurant', 'foodCourt'])));
    }

    private function fila(PlanRequest $s): array
    {
        $titular = $s->restaurant ?? $s->foodCourt;

        return [
            ...PlanRequestService::presentar($s),
            'type'          => $s->restaurant_id ? 'restaurant' : 'food_court',
            'account_id'    => $titular?->id,
            'account_name'  => $titular?->name,
            // Lo que cuesta, para que quien aprueba sepa cuánto esperar.
            'price'         => $s->plan ? $this->subscriptions->precio($s->plan, $s->billing_cycle) : null,
        ];
    }
}
