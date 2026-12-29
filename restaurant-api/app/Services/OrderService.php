<?php

namespace App\Services;

use App\Events\OrderCreated;
use App\Events\OrderStatusUpdated;
use App\Models\Additional;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\OrderItemAdditional;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class OrderService
{
    public function __construct(
        private readonly InventoryService $inventory,
        private readonly MesaSesion $sesion,
    ) {}

    /**
     * Crea un pedido con sus ítems y adicionales.
     *
     * Vive aquí porque hay dos puertas de entrada —el personal y el QR del
     * cliente— y antes la segunda reutilizaba la acción de la primera falsificando
     * la petición con merge(), que es justo como se coló el bug del user_id.
     *
     * @param  array  $data          Datos ya validados
     * @param  Product[]|Collection  $products  Productos del restaurante, indexados por id
     */
    public function create(
        array $data,
        int $restaurantId,
        ?int $userId,
        Collection $products,
        string $status = 'pending',
    ): Order {
        $order = DB::transaction(function () use ($data, $restaurantId, $userId, $products, $status) {
            $subtotal = 0;

            $order = Order::create([
                'restaurant_id'    => $restaurantId,
                'table_id'         => $data['table_id'] ?? null,
                'customer_id'      => $data['customer_id'] ?? null,
                // Null en los pedidos por QR: no hay usuario autenticado detrás.
                'user_id'          => $userId,
                'type'             => $data['type'],
                'status'           => $status,
                'delivery_address' => $data['delivery_address'] ?? null,
                'delivery_notes'   => $data['delivery_notes'] ?? null,
                'notes'            => $data['notes'] ?? null,
                // Quién pidió. Solo lo trae el QR: en el panel el responsable
                // del pedido es el usuario autenticado.
                'diner_name'       => $data['diner_name'] ?? null,
                // Lo pone el panel al tomar un pedido sin conexión (ver OrderController@store).
                'client_uuid'      => $data['client_uuid'] ?? null,
                'subtotal'         => 0,
                'tax_amount'       => 0,
                'discount_amount'  => 0,
                'total'            => 0,
            ]);

            foreach ($data['items'] as $itemData) {
                $product   = $products[$itemData['product_id']];
                $unitPrice = (float) $product->price;

                // Los adicionales suman al precio unitario del ítem.
                $additionalModels = collect();
                $extraPrice       = 0;

                if (!empty($itemData['additionals'])) {
                    // El adicional no tiene restaurant_id: su dueño es el del
                    // grupo. Se comprueba aquí y no en el controlador para
                    // cubrir a la vez el panel y el QR público.
                    $additionalModels = Additional::whereIn('id', $itemData['additionals'])
                        ->whereHas('group', fn($q) => $q->where('restaurant_id', $restaurantId))
                        ->get()
                        ->keyBy('id');

                    // Descartar en silencio los ajenos dejaría al comensal sin
                    // algo que creyó pedir. Lanzar dentro de la transacción
                    // deshace el pedido entero.
                    if ($additionalModels->count() !== count(array_unique($itemData['additionals']))) {
                        throw ValidationException::withMessages([
                            'items' => 'Uno o más adicionales no pertenecen a este restaurante.',
                        ]);
                    }

                    $extraPrice       = (float) $additionalModels->sum('extra_price');
                }

                $itemSubtotal = ($unitPrice + $extraPrice) * $itemData['quantity'];
                $subtotal    += $itemSubtotal;

                $item = OrderItem::create([
                    'order_id'     => $order->id,
                    'product_id'   => $product->id,
                    // Desnormalizado: el histórico no cambia si luego se edita el menú.
                    'product_name' => $product->name,
                    'unit_price'   => $unitPrice + $extraPrice,
                    'quantity'     => $itemData['quantity'],
                    'subtotal'     => $itemSubtotal,
                    'notes'        => $itemData['notes'] ?? null,
                    'status'       => 'pending',
                ]);

                foreach ($additionalModels as $add) {
                    OrderItemAdditional::create([
                        'order_item_id'   => $item->id,
                        'additional_id'   => $add->id,
                        'additional_name' => $add->name,
                        'extra_price'     => $add->extra_price,
                    ]);
                }
            }

            $order->update(['subtotal' => $subtotal, 'total' => $subtotal]);

            // Basta con que el pedido tenga mesa. Lo que la mesa 5 se lleva
            // sigue siendo la mesa 5 ocupada, y comprobar el tipo dejaba un
            // `takeaway` pedido desde el salón sin marcarla.
            if (!empty($data['table_id'])) {
                // La mesa puede ser compartida, del lote del local: esas tienen
                // restaurant_id nulo y sin esto nunca se marcaban ocupadas.
                $lote = Restaurant::whereKey($restaurantId)->value('food_court_id');

                RestaurantTable::where('id', $data['table_id'])
                    ->where(fn($q) => $q->where('restaurant_id', $restaurantId)
                        ->when($lote, fn($q) => $q->orWhere('food_court_id', $lote)))
                    ->update(['status' => 'occupied']);
            }

            return $order;
        });

        $order->load(['items.additionals', 'table', 'customer', 'user']);

        event(new OrderCreated($order));

        return $order;
    }

    /**
     * Cierra una orden y ejecuta todo lo que eso implica.
     *
     * Se llama desde dos sitios —el cambio manual de estado y el registro del
     * pago— y por eso vive aquí: dos implementaciones acabarían divergiendo.
     */
    /**
     * Divide una línea entre su comensal y otros de la misma mesa.
     *
     * Cada uno recibe un pedido propio en `delivered` con una línea de
     * cantidad 0 y su parte del precio: entregado porque no hay nada que
     * cocinar —la cocina no lo ve— y aparte porque el cobro por comensal va
     * por pedidos. Lo que no da la división exacta se queda en la línea
     * original, para que la suma cuadre al peso.
     *
     * @param string[] $comensales
     * @return Order[] los pedidos creados
     */
    public function splitItem(Order $order, OrderItem $item, array $comensales, ?int $userId): array
    {
        return DB::transaction(function () use ($order, $item, $comensales, $userId) {
            $partes  = count($comensales) + 1;
            $total   = (float) $item->subtotal;
            // Un precio entero (lo normal en pesos) se parte en enteros: nadie
            // cobra 8.333,33. Si trae centavos, se parte al centavo.
            $porParte = fmod($total, 1.0) == 0.0
                ? floor($total / $partes)
                : floor($total / $partes * 100) / 100;
            $resto   = round($total - $porParte * ($partes - 1), 2);

            $item->update(['subtotal' => $resto, 'shared_parts' => $partes]);
            $order->update([
                'subtotal' => round((float) $order->subtotal - ($total - $resto), 2),
                'total'    => round((float) $order->total - ($total - $resto), 2),
            ]);

            $creados = [];

            foreach ($comensales as $nombre) {
                $parte = Order::create([
                    'restaurant_id' => $order->restaurant_id,
                    'table_id'      => $order->table_id,
                    'user_id'       => $userId,
                    'type'          => $order->type,
                    'status'        => 'delivered',
                    'diner_name'    => $nombre,
                    'notes'         => "Parte de {$item->product_name}",
                    'subtotal'      => $porParte,
                    'tax_amount'    => 0,
                    'discount_amount' => 0,
                    'total'         => $porParte,
                    'delivered_at'  => now(),
                ]);

                OrderItem::create([
                    'order_id'       => $parte->id,
                    'product_id'     => $item->product_id,
                    'product_name'   => $item->product_name,
                    'unit_price'     => $porParte,
                    'quantity'       => 0,
                    'subtotal'       => $porParte,
                    'status'         => 'delivered',
                    'shared_parts'   => $partes,
                    'shared_from_id' => $item->id,
                ]);

                $creados[] = $parte;
            }

            return $creados;
        });
    }

    public function close(Order $order): Order
    {
        DB::transaction(function () use ($order) {
            $order->update([
                'status'    => 'closed',
                'closed_at' => $order->closed_at ?? now(),
            ]);

            $this->actualizarContadoresCliente($order);

            $this->liberarMesaSiProcede($order);
        });

        // El descuento de inventario abre su propia transacción y emite sus
        // propios eventos de stock bajo.
        $order->load(['items.product.productIngredients.ingredient']);
        $this->inventory->deductForOrder($order);

        // Si era el último, además se van el código y el aviso, y el plano se
        // entera.
        $this->sesion->cerrarSiSinPedidos($order->table_id);

        $order->loadMissing('table');
        event(new OrderStatusUpdated($order));

        return $order;
    }

    /**
     * La mesa vuelve a estar libre solo si no le quedan pedidos vivos.
     */
    private function liberarMesaSiProcede(Order $order): void
    {
        if (!$order->table_id) {
            return;
        }

        $siguenAbiertos = Order::where('table_id', $order->table_id)
            ->where('id', '!=', $order->id)
            ->whereNotIn('status', ['closed', 'cancelled'])
            ->exists();

        if ($siguenAbiertos) {
            return;
        }

        RestaurantTable::find($order->table_id)?->update(['status' => 'available']);
    }

    /**
     * Los contadores del cliente son derivados: se mantienen al cerrar, que es
     * cuando la venta se considera realizada.
     */
    private function actualizarContadoresCliente(Order $order): void
    {
        if (!$order->customer_id) {
            return;
        }

        $order->customer()->increment('total_orders');

        $order->customer()->update([
            'total_spent'   => DB::raw('total_spent + ' . (float) $order->total),
            'last_order_at' => now(),
        ]);
    }
}
