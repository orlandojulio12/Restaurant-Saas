<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PlanRequest;
use App\Models\Restaurant;
use App\Services\PlanRequestService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** El restaurante pide un plan; la plataforma lo aprueba al recibir el pago. */
class PlanRequestController extends Controller
{
    public function __construct(private readonly PlanRequestService $requests) {}

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plan'          => ['required', 'string'],
            'billing_cycle' => ['required', 'in:monthly,yearly'],
            'message'       => ['nullable', 'string', 'max:500'],
        ]);

        $solicitud = $this->requests->solicitar(
            Restaurant::findOrFail($request->input('restaurant_id')),
            $data['plan'],
            $data['billing_cycle'],
            $data['message'] ?? null,
            $request->user()->name,
        );

        return response()->json(PlanRequestService::presentar($solicitud), 201);
    }

    /** Cancelar la propia solicitud mientras siga pendiente. */
    public function destroy(Request $request, PlanRequest $planRequest): JsonResponse
    {
        if ($planRequest->restaurant_id !== (int) $request->input('restaurant_id')) {
            abort(404);
        }

        return response()->json(PlanRequestService::presentar($this->requests->cancelar($planRequest)));
    }
}
