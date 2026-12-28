<?php

namespace App\Http\Controllers\Api;

use App\Events\TableStatusUpdated;
use App\Http\Controllers\Controller;
use App\Http\Resources\OrderResource;
use App\Http\Resources\TableResource;
use App\Models\Order;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Services\MesaSesion;
use App\Services\PlanService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class TableController extends Controller
{
    public function __construct(
        private readonly PlanService $plans,
        private readonly MesaSesion $sesion,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $restaurantId = $request->input('restaurant_id');
        $restaurant   = Restaurant::findOrFail($restaurantId);

        // Un local de plazoleta no tiene mesas propias: su sala es la del lote.
        // De cada mesa ve si está ocupada y quién llama —eso es de la sala—,
        // pero de los pedidos solo los suyos: lo que vende el local de al lado
        // no es asunto suyo, igual que el lote no ve las ventas de nadie.
        $tables = RestaurantTable::with(['zone', 'orders' => fn($q) =>
                $q->whereNotIn('status', Order::TERMINALES)
                  ->where('restaurant_id', $restaurantId)
                  ->with('items')
            ])
            ->when(
                $restaurant->esDePlazoleta(),
                fn($q) => $q->where('food_court_id', $restaurant->food_court_id),
                fn($q) => $q->where('restaurant_id', $restaurantId),
            )
            ->orderBy('number')
            ->get();

        return response()->json(TableResource::collection($tables));
    }

    public function store(Request $request): JsonResponse
    {
        $restaurant = Restaurant::findOrFail($request->input('restaurant_id'));

        if ($restaurant->esDePlazoleta()) {
            return response()->json(['message' => 'Las mesas de este local son de la plazoleta.'], 422);
        }

        $this->plans->assertRoomFor($restaurant, 'tables');

        // number es string(20) en la base: admite "A1" o "Terraza-3", no solo
        // enteros. Y es único por restaurante.
        $data = $request->validate([
            'zone_id'  => ['nullable', 'integer'],
            'number'   => [
                'required', 'string', 'max:20',
                Rule::unique('tables')->where('restaurant_id', $request->input('restaurant_id')),
            ],
            'capacity' => ['nullable', 'integer', 'min:1'],
            'status'   => ['nullable', 'in:available,occupied,reserved,disabled'],
        ]);

        $table = RestaurantTable::create(array_merge($data, [
            'restaurant_id' => $request->input('restaurant_id'),
            'qr_code'       => \Illuminate\Support\Str::uuid()->toString(),
            'status'        => $data['status'] ?? 'available',
        ]));

        $table->load('zone');

        return response()->json(new TableResource($table), 201);
    }

    public function show(Request $request, RestaurantTable $table): JsonResponse
    {
        abort_unless($request->user()->puedeAtenderMesa($table), 403);

        return $this->conPedidos($table, (int) $request->input('restaurant_id'));
    }

    public function update(Request $request, RestaurantTable $table): JsonResponse
    {
        $this->exigirMesaPropia($request, $table);

        $data = $request->validate([
            'zone_id'  => ['nullable', 'integer'],
            'number'   => [
                'sometimes', 'required', 'string', 'max:20',
                Rule::unique('tables')
                    ->where('restaurant_id', $request->input('restaurant_id'))
                    ->ignore($table->id),
            ],
            'capacity' => ['nullable', 'integer', 'min:1'],
            'status'   => ['nullable', 'in:available,occupied,reserved,disabled'],
        ]);

        $table->update($data);

        return response()->json(new TableResource($table));
    }

    public function destroy(Request $request, RestaurantTable $table): JsonResponse
    {
        $this->exigirMesaPropia($request, $table);
        $table->delete();

        return response()->json(null, 204);
    }

    /** El mesero atendió el aviso de la mesa. */
    public function attend(Request $request, RestaurantTable $table): JsonResponse
    {
        abort_unless($request->user()->puedeAtenderMesa($table), 403);

        $this->sesion->atender($table);

        return $this->conPedidos($table, (int) $request->input('restaurant_id'));
    }

    /** Borra el código: el siguiente que escanee abre la mesa de nuevo. */
    public function resetCode(Request $request, RestaurantTable $table): JsonResponse
    {
        abort_unless($request->user()->puedeAtenderMesa($table), 403);

        $this->sesion->cerrar($table);
        event(new TableStatusUpdated($table));

        return $this->conPedidos($table, (int) $request->input('restaurant_id'));
    }

    /**
     * Editar y borrar es cosa del dueño de la mesa: las de plazoleta las maneja
     * el administrador del lote, aunque cualquier local las atienda.
     */
    private function exigirMesaPropia(Request $request, RestaurantTable $table): void
    {
        abort_if(
            $table->restaurant_id === null || $table->restaurant_id !== $request->input('restaurant_id'),
            403,
        );
    }

    private function conPedidos(RestaurantTable $table, ?int $restaurantId = null): JsonResponse
    {
        // En una mesa compartida, el total y los pedidos son solo los del local
        // que pregunta, igual que en el plano.
        $table->load(['zone', 'orders' => fn($q) =>
            $q->whereNotIn('status', Order::TERMINALES)
                ->when($restaurantId, fn($q) => $q->where('restaurant_id', $restaurantId))
                ->with('items')
        ]);

        return response()->json(new TableResource($table));
    }

    public function activeOrders(Request $request, RestaurantTable $table): JsonResponse
    {
        abort_unless($request->user()->puedeAtenderMesa($table), 403);

        // Solo los del local: en una mesa compartida también hay pedidos de otros.
        $orders = Order::with(['items.additionals', 'user'])
            ->where('restaurant_id', $request->input('restaurant_id'))
            ->where('table_id', $table->id)
            ->whereIn('status', Order::ACTIVOS)
            ->latest()
            ->get();

        return response()->json(OrderResource::collection($orders));
    }
}