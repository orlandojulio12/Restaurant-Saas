<?php

namespace App\Http\Controllers\Api\Plataforma;

use App\Http\Controllers\Controller;
use App\Models\Plan;
use App\Services\SubscriptionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Los planes a la venta, de restaurante y de plazoleta. Lo que se cambia aquí
 * sale tal cual en la portada y en los paneles, y manda en los límites desde
 * ese momento. Los pagos ya hechos no cambian: guardan su propio importe.
 */
class PlanController extends Controller
{
    /** Los gratuitos son a donde cae quien vence: no se apagan ni se renombran. */
    private const PROTEGIDOS = [
        SubscriptionService::PLAN_POR_DEFECTO,
        SubscriptionService::PLAN_POR_DEFECTO_PLAZOLETA,
    ];

    public function index(): JsonResponse
    {
        return response()->json(
            Plan::withCount('restaurants')->orderBy('audience')->orderBy('price_monthly')->get()
                ->map(fn(Plan $p) => [
                    ...$p->toPublicArray(),
                    'protected' => in_array($p->name, self::PROTEGIDOS, true),
                ])
        );
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name'     => ['required', 'string', 'max:50', 'alpha_dash', 'unique:plans,name'],
            'audience' => ['required', Rule::in(Plan::AUDIENCES)],
            ...$this->reglas(),
        ]);

        $plan = Plan::create($data);

        return response()->json($plan->toPublicArray(), 201);
    }

    public function update(Request $request, Plan $plan): JsonResponse
    {
        $data = $request->validate($this->reglas(parcial: true));

        if (in_array($plan->name, self::PROTEGIDOS, true) && array_key_exists('is_active', $data) && !$data['is_active']) {
            throw ValidationException::withMessages([
                'is_active' => 'El plan gratuito no se puede apagar: es al que vuelve quien no renueva.',
            ]);
        }

        $plan->update($data);

        return response()->json($plan->fresh()->toPublicArray());
    }

    private function reglas(bool $parcial = false): array
    {
        $req = $parcial ? 'sometimes' : 'required';

        return [
            'display_name'      => [$req, 'string', 'max:60'],
            'price_monthly'     => [$req, 'numeric', 'min:0'],
            'price_yearly'      => [$req, 'numeric', 'min:0'],
            'max_tables'        => ['sometimes', 'integer', 'min:0'],
            'max_products'      => ['sometimes', 'integer', 'min:0'],
            'max_daily_orders'  => ['sometimes', 'integer', 'min:0'],
            'max_locals'        => ['sometimes', 'integer', 'min:0'],
            'max_shared_tables' => ['sometimes', 'integer', 'min:0'],
            'has_whatsapp'      => ['sometimes', 'boolean'],
            'has_inventory'     => ['sometimes', 'boolean'],
            'has_reports'       => ['sometimes', 'boolean'],
            'has_financials'    => ['sometimes', 'boolean'],
            'has_menu_import'   => ['sometimes', 'boolean'],
            'is_active'         => ['sometimes', 'boolean'],
        ];
    }
}
