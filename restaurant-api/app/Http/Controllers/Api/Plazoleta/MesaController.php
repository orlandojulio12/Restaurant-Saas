<?php

namespace App\Http\Controllers\Api\Plazoleta;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\FoodCourt;
use App\Models\RestaurantTable;
use App\Services\PlanService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Las mesas compartidas del lote.
 *
 * Aparte de TableController: aquí no hay plan, ni zonas, y la respuesta no lleva
 * pedidos ni totales, que son de cada local.
 */
class MesaController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $mesas = RestaurantTable::where('food_court_id', $request->input('food_court_id'))
            ->orderBy('number')
            ->get();

        return response()->json($mesas->map(fn(RestaurantTable $m) => $this->payload($m)));
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate($this->reglas($request));

        $plazoleta = FoodCourt::findOrFail($request->input('food_court_id'));
        $mensaje   = app(PlanService::class)->foodCourtLimitMessage($plazoleta, 'shared_tables');

        if ($mensaje) {
            return response()->json([
                'message'  => $mensaje . ' Pide un plan mayor para seguir.',
                'resource' => 'shared_tables',
            ], 403);
        }

        $mesa = RestaurantTable::create([
            'capacity'      => 4,
            'status'        => 'available',
            ...$data,
            'food_court_id' => $request->input('food_court_id'),
            'qr_code'       => Str::uuid()->toString(),
        ]);

        return response()->json($this->payload($mesa), 201);
    }

    public function update(Request $request, string $mesa): JsonResponse
    {
        $mesa = $this->mesaPropia($request, $mesa);

        $mesa->update($request->validate($this->reglas($request, $mesa)));

        return response()->json($this->payload($mesa));
    }

    public function destroy(Request $request, string $mesa): JsonResponse
    {
        $mesa = $this->mesaPropia($request, $mesa);

        // Borrarla dejaría esos pedidos sin mesa, y sin forma de cobrarlos juntos.
        if ($mesa->orders()->whereIn('status', Order::ACTIVOS)->exists()) {
            return response()->json(['message' => 'La mesa tiene pedidos abiertos.'], 409);
        }

        $mesa->delete();

        return response()->json(null, 204);
    }

    /** Una mesa de otra plazoleta responde como una que no existe. */
    private function mesaPropia(Request $request, string $id): RestaurantTable
    {
        return RestaurantTable::where('food_court_id', $request->input('food_court_id'))->findOrFail($id);
    }

    private function reglas(Request $request, ?RestaurantTable $mesa = null): array
    {
        $unico = Rule::unique('tables')->where('food_court_id', $request->input('food_court_id'));

        return [
            // string y no entero: admite "A1" o "Terraza-3".
            'number'   => [
                ...($mesa ? ['sometimes'] : []), 'required', 'string', 'max:20',
                $mesa ? $unico->ignore($mesa->id) : $unico,
            ],
            'capacity' => ['sometimes', 'required', 'integer', 'min:1'],
            'status'   => ['sometimes', 'required', 'in:available,occupied,reserved,disabled'],
        ];
    }

    private function payload(RestaurantTable $mesa): array
    {
        return $mesa->only(['id', 'number', 'capacity', 'status', 'qr_code']);
    }
}
