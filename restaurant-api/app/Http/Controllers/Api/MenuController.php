<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\CargaCocina;
use App\Models\Category;
use App\Models\Order;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Services\MesaSesion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MenuController extends Controller
{
    public function __construct(private readonly MesaSesion $sesion) {}

    public function public(Request $request, string $restaurantSlug): JsonResponse
    {
        $restaurant = Restaurant::where('slug', $restaurantSlug)
            ->where('is_active', true)
            ->firstOrFail();

        // Con el menú exprés encendido no salen los platos lentos.
        $expreso = app(CargaCocina::class)->limiteExpreso($restaurant->id);

        $categories = Category::with([
                'products' => fn($q) => $q->where('is_available', true)
                    ->when($expreso !== null, fn($q) => $q->where('preparation_time', '<=', $expreso))
                    ->orderBy('sort_order')
                    ->with(['additionalGroups.additionals' => fn($q) => $q->where('is_available', true)]),
            ])
            ->where('restaurant_id', $restaurant->id)
            ->where('is_active', true)
            ->orderBy('sort_order')
            ->get();

        // La mesa llega por su código único, no por id: el id es secuencial y
        // bastaría con cambiarlo en la URL para pedir a cuenta de otra mesa.
        $mesa = null;

        if ($request->filled('qr')) {
            $encontrada = RestaurantTable::where('restaurant_id', $restaurant->id)
                ->where('qr_code', $request->input('qr'))
                ->first();

            if ($encontrada) {
                $mesa = ['id' => $encontrada->id, 'number' => $encontrada->number];
            }
        }

        return response()->json([
            'restaurant' => [
                'id'          => $restaurant->id,
                'name'        => $restaurant->name,
                'logo_url'    => $restaurant->logo_url,
                // Nulos mientras el restaurante no configure su marca; la carta
                // cae entonces en la paleta por defecto.
                'brand_color' => $restaurant->brand_color,
                'cover_url'   => $restaurant->cover_url,
                'address'     => $restaurant->address,
                'currency'    => $restaurant->currency,
            ],
            // null si el QR no corresponde a ninguna mesa de este restaurante.
            'table'      => $mesa,
            // La carta lo dice para que no extrañe que falten platos.
            'express'    => $expreso !== null,
            // Para que la carta sepa si tiene que pedir el código de la mesa.
            'table_code_required' => $this->sesion->requiereCodigo($restaurant->id),
            'categories' => $categories->map(fn($cat) => [
                'id'       => $cat->id,
                'name'     => $cat->name,
                'image_url'=> $cat->image_url,
                'products' => $cat->products->map(fn($p) => [
                    'id'               => $p->id,
                    'name'             => $p->name,
                    'description'      => $p->description,
                    'image_url'        => $p->image_url,
                    'price'            => $p->price,
                    'preparation_time' => $p->preparation_time,
                    // Se ofrece en el carrito («¿Algo más?»); lo elige el dueño.
                    'is_suggested'     => (bool) $p->is_suggested,
                    'additional_groups'=> $p->additionalGroups->map(fn($g) => [
                        'id'             => $g->id,
                        'name'           => $g->name,
                        'selection_type' => $g->selection_type,
                        'is_required'    => $g->is_required,
                        'additionals'    => $g->additionals->map(fn($a) => [
                            'id'          => $a->id,
                            'name'        => $a->name,
                            'extra_price' => $a->extra_price,
                        ]),
                    ]),
                ]),
            ]),
        ]);
    }

    /**
     * El primero que escanea abre la mesa y se lleva el código.
     *
     * Si ya está abierta no se devuelve nada: el código lo tiene que dar quien
     * está sentado (o el mesero), no la API.
     */
    public function openTable(string $restaurantSlug, string $qrCode): JsonResponse
    {
        $restaurant = Restaurant::where('slug', $restaurantSlug)
            ->where('is_active', true)
            ->firstOrFail();

        $mesa = RestaurantTable::where('restaurant_id', $restaurant->id)
            ->where('qr_code', $qrCode)
            ->firstOrFail();

        if (!$this->sesion->requiereCodigoEn($mesa)) {
            return response()->json(['code' => null]);
        }

        $codigo = $this->sesion->abrir($mesa);

        if ($codigo === null) {
            return response()->json([
                'error'   => 'mesa_abierta',
                'message' => 'Esta mesa ya está abierta. Pide el código a quien la abrió o al mesero.',
            ], 409);
        }

        return response()->json(['code' => $codigo], 201);
    }

    /**
     * Llamar al mesero o pedir la cuenta desde la mesa.
     *
     * Pide el código como el resto: desde fuera, con una foto del QR, no se
     * puede mandar al mesero de paseo. "Pedir la cuenta" solo avisa; el cobro
     * sigue siendo manual.
     */
    public function callWaiter(Request $request, string $restaurantSlug, string $qrCode): JsonResponse
    {
        $restaurant = Restaurant::where('slug', $restaurantSlug)
            ->where('is_active', true)
            ->firstOrFail();

        $mesa = RestaurantTable::where('restaurant_id', $restaurant->id)
            ->where('qr_code', $qrCode)
            ->firstOrFail();

        $data = $request->validate([
            'type' => ['required', 'in:waiter,bill'],
        ]);

        $codigo = $request->input('code');

        if ($error = $this->sesion->verificar($mesa, is_string($codigo) ? $codigo : null)) {
            return $error;
        }

        $this->sesion->avisar($mesa, $data['type']);

        // El aviso vigente, que puede no ser el pedido: la cuenta no se pisa.
        return response()->json([
            'call_type' => $mesa->call_type,
            'called_at' => $mesa->called_at,
        ]);
    }

    /**
     * Lo que la mesa lleva pedido, para el propio comensal.
     *
     * Sin esto cada móvil pide a ciegas: tres personas sentadas juntas escanean
     * el mismo código, cada una arma su carrito por su cuenta y ninguna ve lo
     * que ya mandaron las demás. El resultado son limonadas duplicadas y gente
     * preguntándole al mesero si su plato entró.
     *
     * Se identifica por el código del QR, no por el id de la mesa, y además
     * pide el código de la mesa (salvo que el restaurante lo tenga apagado):
     * el QR solo no demuestra que haya alguien sentado. Aun así solo salen
     * líneas, estados y totales —nunca el teléfono ni el nombre del cliente
     * registrado—, porque el ajuste puede estar apagado y el QR está impreso a
     * la vista de cualquiera que pase.
     */
    public function tableState(Request $request, string $restaurantSlug, string $qrCode): JsonResponse
    {
        $restaurant = Restaurant::where('slug', $restaurantSlug)
            ->where('is_active', true)
            ->firstOrFail();

        $mesa = RestaurantTable::where('restaurant_id', $restaurant->id)
            ->where('qr_code', $qrCode)
            ->firstOrFail();

        // Un `?code[]=` llegaría como array: eso es lo mismo que no mandar nada.
        $codigo = $request->query('code');

        if ($error = $this->sesion->verificar($mesa, is_string($codigo) ? $codigo : null)) {
            return $error;
        }

        // La cuenta abierta de la mesa son sus pedidos activos: al cobrar pasan
        // a 'closed' y desaparecen de aquí solos. No hace falta más sesión.
        $pedidos = Order::with('items.additionals')
            ->where('restaurant_id', $restaurant->id)
            ->where('table_id', $mesa->id)
            ->whereIn('status', Order::ACTIVOS)
            ->oldest()
            ->get();

        return response()->json(self::cuentaPublica($mesa, $pedidos));
    }

    /**
     * La cuenta de una mesa tal como la ve el comensal. La comparten la carta de
     * un local y la del lote, que solo se diferencian en cómo encuentran la mesa.
     *
     * @param \Illuminate\Support\Collection<int, Order> $pedidos
     */
    public static function cuentaPublica(RestaurantTable $mesa, $pedidos): array
    {
        return [
            'table'  => ['id' => $mesa->id, 'number' => $mesa->number],
            // El aviso al mesero que sigue sin atender: 'waiter', 'bill' o null.
            'call_type' => $mesa->call_type,
            'orders' => $pedidos->values()->map(fn($pedido, $i) => [
                'id'         => $pedido->id,
                // En una mesa de plazoleta cada ronda es de un local: el
                // comensal tiene que saber a qué cocina fue cada cosa.
                'restaurant' => $pedido->relationLoaded('restaurant') && $pedido->restaurant
                    ? ['name' => $pedido->restaurant->name, 'slug' => $pedido->restaurant->slug]
                    : null,
                // Número de ronda dentro de la mesa, que es como lo cuenta el
                // comensal: "lo que pedimos primero" y no el id global.
                'round'      => $i + 1,
                'status'     => $pedido->status,
                'type'       => $pedido->type,
                'diner_name' => $pedido->diner_name,
                'total'      => $pedido->total,
                'created_at' => $pedido->created_at,
                'items'      => $pedido->items->map(fn($item) => [
                    // Para «Pedir igual»: la carta lo busca en lo que hoy se
                    // vende, así que un plato retirado simplemente no lo ofrece.
                    'product_id'     => $item->product_id,
                    'additional_ids' => $item->additionals->pluck('additional_id')->filter()->values(),
                    'name'        => $item->product_name,
                    'quantity'    => $item->quantity,
                    'subtotal'    => $item->subtotal,
                    'additionals' => $item->additionals->pluck('additional_name'),
                    // Plato compartido: entre cuántos, y si esta línea es una parte.
                    'shared_parts' => $item->shared_parts,
                    'is_share'     => $item->shared_from_id !== null,
                ]),
            ]),
            // Lo que le toca a cada uno. El comensal quiere saber lo suyo, no
            // solo el total de la mesa, y el dato ya está: cada pedido trae su
            // `diner_name` porque cada quien pidió desde su propio móvil.
            'diners' => Order::repartoPorComensal($pedidos),
            // Sin impuestos ni descuentos: es una referencia para el comensal,
            // no la cuenta definitiva. Esa la cierra la caja.
            'total'  => round($pedidos->sum(fn($p) => (float) $p->total), 2),
        ];
    }
}
