<?php

namespace App\Http\Controllers\Api;

use App\Events\OrderStatusUpdated;
use App\Http\Controllers\Controller;
use App\Services\CargaCocina;
use App\Http\Resources\OrderResource;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Models\RestaurantTable;
use App\Services\MesaSesion;
use App\Services\OrderService;
use App\Services\PlanService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;

class OrderController extends Controller
{
    public function __construct(
        private readonly OrderService $orders,
        private readonly PlanService $plans,
        private readonly MesaSesion $sesion,
    ) {}

    // Transiciones de estado válidas
    private const TRANSITIONS = [
        // El comensal propone desde el QR; el mesero confirma o descarta.
        'proposed'   => ['pending',   'cancelled'],
        'pending'    => ['preparing', 'cancelled'],
        'preparing'  => ['ready',     'cancelled'],
        'ready'      => ['delivered', 'on_the_way'],
        'on_the_way' => ['delivered'],
        'delivered'  => ['closed'],
        'closed'     => [],
        'cancelled'  => [],
    ];

    // Timestamp que se actualiza en cada transición
    private const STATUS_TIMESTAMPS = [
        // Confirmar una propuesta es lo único que entra en 'pending'.
        'pending'    => 'confirmed_at',
        'preparing'  => 'preparing_at',
        'ready'      => 'ready_at',
        'delivered'  => 'delivered_at',
        'on_the_way' => 'delivered_at',
        'closed'     => 'closed_at',
    ];

    public function index(Request $request): JsonResponse
    {
        $restaurantId = $request->input('restaurant_id');

        $query = Order::with(['items.additionals', 'table', 'customer', 'user'])
            ->where('restaurant_id', $restaurantId);

        if ($request->filled('status')) {
            $query->where('status', $request->input('status'));
        }
        if ($request->filled('type')) {
            $query->where('type', $request->input('type'));
        }
        if ($request->filled('table_id')) {
            $query->where('table_id', $request->input('table_id'));
        }
        if ($request->filled('date')) {
            $query->whereDate('created_at', $request->input('date'));
        }

        $perPage = (int) $request->input('per_page', 20);
        $orders  = $query->latest()->paginate($perPage);

        return response()->json(OrderResource::collection($orders)->response()->getData(true));
    }

    /**
     * Crear un pedido desde el panel del restaurante.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'type'                  => ['required', 'in:dine_in,delivery,counter,takeaway'],
            'table_id'              => ['nullable', 'integer'],
            'customer_id'           => ['nullable', 'integer'],
            'delivery_address'      => ['nullable', 'string'],
            'delivery_notes'        => ['nullable', 'string'],
            'notes'                 => ['nullable', 'string'],
            'items'                 => ['required', 'array', 'min:1'],
            'items.*.product_id'    => ['required', 'integer'],
            'items.*.quantity'      => ['required', 'integer', 'min:1'],
            'items.*.notes'         => ['nullable', 'string'],
            'items.*.additionals'   => ['nullable', 'array'],
            'items.*.additionals.*' => ['integer'],
        ]);

        $restaurantId = (int) $request->input('restaurant_id');

        // La mesa llega del cliente: sin esto, con un id ajeno el pedido caería
        // en la cuenta de otro local o en una mesa de plazoleta. La fase 3 lo
        // relajará a User::puedeAtenderMesa para las mesas compartidas.
        if (isset($data['table_id'])
            && !RestaurantTable::where('restaurant_id', $restaurantId)->whereKey($data['table_id'])->exists()) {
            throw ValidationException::withMessages(['table_id' => 'Esa mesa no es de este local.']);
        }

        // Lo mismo con el cliente: la respuesta del pedido trae su nombre y su
        // teléfono, así que un id ajeno filtraría la agenda de otro local.
        if (isset($data['customer_id'])
            && !Customer::where('restaurant_id', $restaurantId)->whereKey($data['customer_id'])->exists()) {
            throw ValidationException::withMessages(['customer_id' => 'Ese cliente no es de este local.']);
        }

        if ($error = $this->validarPedido($data, $restaurantId)) {
            return $error;
        }

        $order = $this->orders->create(
            $data,
            $restaurantId,
            $request->user()?->id,
            $this->productosDelRestaurante($data, $restaurantId),
        );

        return response()->json(new OrderResource($order), 201);
    }

    public function show(Request $request, Order $order): JsonResponse
    {
        $this->authorizeRestaurant($request, $order);
        $order->load(['items.additionals', 'table', 'customer', 'user', 'payment']);

        return response()->json(new OrderResource($order));
    }

    public function update(Request $request, Order $order): JsonResponse
    {
        $this->authorizeRestaurant($request, $order);

        $data = $request->validate([
            'notes'            => ['nullable', 'string'],
            'delivery_address' => ['nullable', 'string'],
            'delivery_notes'   => ['nullable', 'string'],
        ]);

        $order->update($data);

        return response()->json(new OrderResource($order));
    }

    public function destroy(Request $request, Order $order): JsonResponse
    {
        $this->authorizeRestaurant($request, $order);
        $order->update(['status' => 'cancelled']);

        return response()->json(null, 204);
    }

    public function updateStatus(Request $request, Order $order): JsonResponse
    {
        $this->authorizeRestaurant($request, $order);

        $data = $request->validate([
            'status' => ['required', 'string'],
        ]);

        $newStatus  = $data['status'];
        $validNext  = self::TRANSITIONS[$order->status] ?? [];

        if (!in_array($newStatus, $validNext)) {
            return response()->json([
                'message' => "Transición inválida: {$order->status} → {$newStatus}. Permitidos: " . implode(', ', $validNext),
            ], 422);
        }

        $updates = ['status' => $newStatus];

        if (isset(self::STATUS_TIMESTAMPS[$newStatus])) {
            $updates[self::STATUS_TIMESTAMPS[$newStatus]] = now();
        }

        if ($newStatus === 'closed') {
            // Liberar mesa, descontar inventario, actualizar contadores del
            // cliente y emitir eventos: todo vive en OrderService, que comparte
            // con el registro de pagos.
            $order->update($updates);
            app(OrderService::class)->close($order);
        } else {
            $order->update($updates);

            $order->loadMissing('table');
            event(new OrderStatusUpdated($order));
        }

        $order->load(['items.additionals', 'table', 'customer', 'user']);

        return response()->json(new OrderResource($order));
    }

    /**
     * Crear un pedido desde el QR de la mesa, sin sesión.
     *
     * Ruta pública: el restaurante se resuelve por el slug y el pedido queda sin
     * usuario asociado.
     */
    public function storeFromQr(Request $request): JsonResponse
    {
        $data = $request->validate([
            'restaurant_slug'       => ['required', 'string'],
            // El código del QR identifica la mesa sin ser adivinable, y es lo
            // único que se admite: con un table_id secuencial, cualquiera podría
            // bloquear mesas ajenas a fuerza de fallar el código. El personal
            // crea sus pedidos por /orders, con sesión.
            'qr_code'               => ['required', 'string'],
            // El código de 4 cifras de la mesa abierta.
            'code'                  => ['nullable', 'string'],
            // Para la mesa o para llevar. El comensal no puede abrir un
            // domicilio ni un pedido de barra desde aquí.
            'type'                  => ['nullable', 'in:' . implode(',', Order::TIPOS_QR)],
            // Con varios móviles pidiendo a la misma mesa, sin esto el mesero
            // no sabe de quién es cada plato.
            'diner_name'            => ['nullable', 'string', 'max:60'],
            'notes'                 => ['nullable', 'string'],
            'items'                 => ['required', 'array', 'min:1'],
            'items.*.product_id'    => ['required', 'integer'],
            'items.*.quantity'      => ['required', 'integer', 'min:1'],
            'items.*.notes'         => ['nullable', 'string'],
            'items.*.additionals'   => ['nullable', 'array'],
            'items.*.additionals.*' => ['integer'],
        ]);

        $restaurant = Restaurant::where('slug', $data['restaurant_slug'])
            ->where('is_active', true)
            ->firstOrFail();

        // La mesa llega del cliente, así que se resuelve siempre contra este
        // restaurante: un QR de otro local no vale.
        $mesa = RestaurantTable::where('restaurant_id', $restaurant->id)
            ->where('qr_code', $data['qr_code'])
            ->first();

        if (!$mesa) {
            return response()->json(['message' => 'La mesa no pertenece a este restaurante.'], 422);
        }

        // Antes que cualquier otra cosa: sin el código no se llega a saber ni
        // qué productos existen ni si queda cupo de pedidos.
        if ($error = $this->sesion->verificar($mesa, $data['code'] ?? null)) {
            return $error;
        }

        // La mesa se conserva incluso en lo que se llevan: es la misma cuenta
        // y el mismo grupo de comensales, solo cambia cómo se empaca.
        $data['table_id'] = $mesa->id;

        $data['type'] = $data['type'] ?? 'dine_in';

        if ($error = $this->validarPedido($data, $restaurant->id)) {
            return $error;
        }

        // Una carta cargada antes de encender el menú exprés todavía muestra
        // los platos lentos: se rechazan aquí, que es donde manda.
        if (($expreso = app(CargaCocina::class)->limiteExpreso($restaurant->id)) !== null) {
            $lentos = Product::where('restaurant_id', $restaurant->id)
                ->whereIn('id', collect($data['items'])->pluck('product_id'))
                ->where('preparation_time', '>', $expreso)
                ->pluck('name');

            if ($lentos->isNotEmpty()) {
                return response()->json([
                    'message' => 'La cocina está a tope y ' . $lentos->join(', ', ' y ') . ' tarda más de la cuenta ahora mismo. Elige otro plato.',
                    'error'   => 'menu_expreso',
                    'products' => $lentos->values(),
                ], 422);
            }
        }

        // Opcional por restaurante: con la confirmación activada el pedido
        // llega al mesero como propuesta en vez de bajar solo a cocina. Evita
        // que cualquiera sentado en la mesa mande comanda sin que nadie mire.
        $requiereConfirmacion = RestaurantSetting::where('restaurant_id', $restaurant->id)
            ->where('key_name', 'qr_confirm')
            ->value('value');

        $estado = filter_var($requiereConfirmacion ?? '1', FILTER_VALIDATE_BOOL)
            ? 'proposed'
            : 'pending';

        $order = $this->orders->create(
            $data,
            $restaurant->id,
            null,
            $this->productosDelRestaurante($data, $restaurant->id),
            $estado,
        );

        return response()->json(new OrderResource($order), 201);
    }

    /**
     * Reglas comunes a las dos formas de crear un pedido.
     */
    private function validarPedido(array $data, int $restaurantId): ?JsonResponse
    {
        $this->plans->assertRoomFor(Restaurant::findOrFail($restaurantId), 'daily_orders');

        if ($data['type'] === 'dine_in' && empty($data['table_id'])) {
            return response()->json(['message' => 'table_id es requerido para pedidos en mesa.'], 422);
        }

        $productIds = collect($data['items'])->pluck('product_id')->unique();

        $existentes = Product::where('restaurant_id', $restaurantId)
            ->whereIn('id', $productIds)
            ->count();

        if ($existentes !== $productIds->count()) {
            return response()->json(['message' => 'Uno o más productos no pertenecen a este restaurante.'], 422);
        }

        return null;
    }

    private function productosDelRestaurante(array $data, int $restaurantId): Collection
    {
        return Product::where('restaurant_id', $restaurantId)
            ->whereIn('id', collect($data['items'])->pluck('product_id')->unique())
            ->get()
            ->keyBy('id');
    }

    /**
     * Divide un plato entre su comensal y otros de la mesa.
     *
     * Solo en pedidos de mesa ya confirmados y aún sin cobrar, y una vez por
     * línea: dividir una parte otra vez dejaría un rastro que nadie entiende
     * en la cuenta. Los nombres se comparan sin mayúsculas, igual que en el
     * reparto, y el del propio pedido no cuenta como otro comensal.
     */
    public function splitItem(Request $request, Order $order, OrderItem $item): JsonResponse
    {
        $this->authorizeRestaurant($request, $order);
        abort_if($item->order_id !== $order->id, 404);

        $data = $request->validate([
            'diners'   => ['required', 'array', 'min:1', 'max:9'],
            'diners.*' => ['required', 'string', 'max:60'],
        ]);

        if (!$order->table_id || !in_array($order->status, Order::ACTIVOS, true) || $order->status === 'proposed') {
            return response()->json([
                'message' => 'Solo se divide un plato de una mesa con el pedido confirmado y sin cobrar.',
            ], 422);
        }

        if ($item->shared_parts !== null || (int) $item->quantity === 0) {
            return response()->json(['message' => 'Ese plato ya está dividido.'], 422);
        }

        $propio = mb_strtolower(trim((string) $order->diner_name));
        $nombres = collect($data['diners'])
            ->map(fn($n) => trim($n))
            ->filter(fn($n) => $n !== '' && mb_strtolower($n) !== $propio)
            ->unique(fn($n) => mb_strtolower($n))
            ->values();

        if ($nombres->isEmpty()) {
            return response()->json(['message' => 'Di con quién se comparte: otro nombre que no sea el de este pedido.'], 422);
        }

        $partes = $this->orders->splitItem($order, $item, $nombres->all(), $request->user()?->id);

        return response()->json([
            'order'  => new OrderResource($order->fresh(['items.additionals', 'table'])),
            'shares' => collect($partes)->map(fn(Order $p) => [
                'id'         => $p->id,
                'diner_name' => $p->diner_name,
                'total'      => (float) $p->total,
            ]),
        ], 201);
    }

    private function authorizeRestaurant(Request $request, Order $order): void
    {
        abort_if($order->restaurant_id !== $request->input('restaurant_id'), 403);
    }
}