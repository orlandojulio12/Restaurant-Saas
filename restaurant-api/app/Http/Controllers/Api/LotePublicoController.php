<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\FoodCourt;
use App\Models\Order;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Services\MesaSesion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * La carta del lote: lo que ve quien escanea el QR de una mesa compartida.
 *
 * No tiene carta propia. Lista los locales y cada uno enseña la suya por
 * `GET /menu/{slug}`, que ya es pública; aquí solo vive lo que es de la mesa y
 * no de un local: su código, su cuenta y sus avisos. La cuenta junta los pedidos
 * de todos los locales, porque es lo que el grupo sentado tiene delante.
 */
class LotePublicoController extends Controller
{
    public function __construct(private readonly MesaSesion $sesion) {}

    public function show(Request $request, string $slug): JsonResponse
    {
        $lote = $this->lote($slug);

        // Igual que en la carta de un local: la mesa llega por su QR, nunca por id.
        $mesa = $request->filled('qr') ? $this->mesa($lote, (string) $request->input('qr'), false) : null;

        $locales = Restaurant::where('food_court_id', $lote->id)
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['name', 'slug', 'logo_url', 'brand_color']);

        return response()->json([
            'food_court' => [
                'name'        => $lote->name,
                'slug'        => $lote->slug,
                'logo_url'    => $lote->logo_url,
                'cover_url'   => $lote->cover_url,
                'brand_color' => $lote->brand_color,
                'address'     => $lote->address,
                'currency'    => $lote->currency,
            ],
            'table'               => $mesa ? ['id' => $mesa->id, 'number' => $mesa->number] : null,
            'table_code_required' => (bool) $lote->table_code_required,
            // El panel de cada local lo lee para ofrecer «¿Para qué local?» al
            // tomar un pedido en una mesa compartida.
            'staff_cross_orders'  => (bool) $lote->staff_cross_orders,
            'locals'              => $locales,
        ]);
    }

    public function tableState(Request $request, string $slug, string $qrCode): JsonResponse
    {
        $mesa = $this->mesa($this->lote($slug), $qrCode);

        $codigo = $request->query('code');

        if ($error = $this->sesion->verificar($mesa, is_string($codigo) ? $codigo : null)) {
            return $error;
        }

        // Sin filtrar por local: la mesa solo tiene pedidos de locales del lote,
        // y el comensal tiene que ver lo que pidió a cada uno.
        $pedidos = Order::with(['items.additionals', 'restaurant:id,name,slug'])
            ->where('table_id', $mesa->id)
            ->whereIn('status', Order::ACTIVOS)
            ->oldest()
            ->get();

        return response()->json(MenuController::cuentaPublica($mesa, $pedidos));
    }

    /** Mismas reglas que en la carta de un local; ver `MenuController::openTable`. */
    public function openTable(string $slug, string $qrCode): JsonResponse
    {
        $mesa = $this->mesa($this->lote($slug), $qrCode);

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
     * El aviso sale en la sala compartida de todos los locales: el mesero que
     * esté más cerca es el que va, sea del local que sea.
     */
    public function callWaiter(Request $request, string $slug, string $qrCode): JsonResponse
    {
        $mesa = $this->mesa($this->lote($slug), $qrCode);

        $data = $request->validate([
            'type' => ['required', 'in:waiter,bill'],
        ]);

        $codigo = $request->input('code');

        if ($error = $this->sesion->verificar($mesa, is_string($codigo) ? $codigo : null)) {
            return $error;
        }

        $this->sesion->avisar($mesa, $data['type']);

        return response()->json([
            'call_type' => $mesa->call_type,
            'called_at' => $mesa->called_at,
        ]);
    }

    private function lote(string $slug): FoodCourt
    {
        return FoodCourt::where('slug', $slug)->where('is_active', true)->firstOrFail();
    }

    private function mesa(FoodCourt $lote, string $qrCode, bool $obligatoria = true): ?RestaurantTable
    {
        $consulta = RestaurantTable::where('food_court_id', $lote->id)->where('qr_code', $qrCode);

        return $obligatoria ? $consulta->firstOrFail() : $consulta->first();
    }
}
