<?php

namespace App\Http\Controllers\Api\Plataforma;

use App\Http\Controllers\Controller;
use App\Models\Subscription;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Cada activación de plan es un pago recibido: este es el libro de ingresos. */
class PagoController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        // El libro es de pagos recibidos: la prueba gratis no entra.
        $pagina = Subscription::with(['plan:id,name,display_name', 'restaurant:id,name', 'foodCourt:id,name'])
            ->where('is_trial', false)
            ->latest()
            ->paginate(25);

        return response()->json([
            'data' => collect($pagina->items())->map(fn(Subscription $s) => [
                'id'           => $s->id,
                'type'         => $s->restaurant_id ? 'restaurant' : 'food_court',
                'account_id'   => $s->restaurant_id ?? $s->food_court_id,
                'account_name' => $s->restaurant?->name ?? $s->foodCourt?->name,
                'plan_name'    => $s->plan?->display_name,
                'status'       => $s->status,
                'cycle'        => $s->billing_cycle,
                'from'         => $s->current_period_start->toDateString(),
                'to'           => $s->current_period_end->toDateString(),
                'reference'    => $s->payment_reference,
                'amount'       => $s->amount !== null ? (float) $s->amount : null,
                'created_at'   => $s->created_at?->toIso8601String(),
            ]),
            'meta' => ['current_page' => $pagina->currentPage(), 'last_page' => $pagina->lastPage(), 'total' => $pagina->total()],
        ]);
    }
}
