<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Payment;
use App\Models\Shift;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Turnos de caja con cierre ciego.
 *
 * La regla que no conviene relajar: **mientras el turno está abierto no se dice
 * cuánto efectivo debería haber.** Quien cuenta escribe lo que tiene en la mano
 * y solo entonces ve lo esperado y la diferencia. Si viera la cifra antes,
 * contaría hasta llegar a ella y el faltante no saldría nunca.
 *
 * Lo esperado sale de los pagos en efectivo hechos durante el turno, con lo
 * que de verdad quedó en el cajón: `amount - change_amount` (la propina en
 * efectivo también entra al cajón, así que no se resta).
 */
class ShiftController extends Controller
{
    public function current(Request $request): JsonResponse
    {
        $turno = $this->abierto($request->input('restaurant_id'));

        return response()->json([
            'shift' => $turno ? [
                'id'           => $turno->id,
                'started_at'   => $turno->started_at->toIso8601String(),
                'opening_cash' => (float) $turno->opening_cash,
                'opened_by'    => $turno->user?->name,
                // Cuántos cobros lleva, para saber que la caja está viva. El
                // dinero no: eso es lo que el cierre ciego esconde.
                'payments'     => $this->pagos($turno)->count(),
            ] : null,
        ]);
    }

    public function open(Request $request): JsonResponse
    {
        $data = $request->validate([
            'opening_cash' => ['required', 'numeric', 'min:0'],
        ]);

        $restaurantId = $request->input('restaurant_id');

        $turno = DB::transaction(function () use ($restaurantId, $data, $request) {
            // Una sola caja por local: dos turnos abiertos se repartirían los
            // mismos cobros y ninguno cuadraría.
            if (Shift::where('restaurant_id', $restaurantId)->whereNull('ended_at')->lockForUpdate()->exists()) {
                return null;
            }

            return Shift::create([
                'restaurant_id' => $restaurantId,
                'user_id'       => $request->user()->id,
                'started_at'    => now(),
                'opening_cash'  => $data['opening_cash'],
            ]);
        });

        if (!$turno) {
            return response()->json(['message' => 'Ya hay una caja abierta. Ciérrala antes de abrir otra.'], 409);
        }

        return response()->json(['id' => $turno->id], 201);
    }

    public function close(Request $request, Shift $shift): JsonResponse
    {
        abort_if($shift->restaurant_id !== $request->input('restaurant_id'), 403);

        if ($shift->ended_at !== null) {
            return response()->json(['message' => 'Esta caja ya se cerró.'], 409);
        }

        $data = $request->validate([
            'counted_cash' => ['required', 'numeric', 'min:0'],
            'notes'        => ['nullable', 'string', 'max:255'],
        ]);

        $fin = now();

        $porMetodo = $this->pagos($shift, $fin)
            ->get(['method', 'amount', 'change_amount', 'tip_amount'])
            ->groupBy('method')
            ->map(fn($grupo) => [
                'count'  => $grupo->count(),
                'amount' => round($grupo->sum(fn($p) => (float) $p->amount - (float) $p->change_amount), 2),
                'tips'   => round($grupo->sum(fn($p) => (float) $p->tip_amount), 2),
            ]);

        $esperado = round((float) $shift->opening_cash + ($porMetodo['cash']['amount'] ?? 0), 2);
        $contado  = round((float) $data['counted_cash'], 2);

        $shift->update([
            'ended_at'      => $fin,
            'counted_cash'  => $contado,
            'expected_cash' => $esperado,
            'difference'    => round($contado - $esperado, 2),
            'totals'        => $porMetodo->all(),
            'notes'         => $data['notes'] ?? null,
            'closed_by'     => $request->user()->id,
        ]);

        return response()->json($this->presentar($shift->fresh(['user', 'closer'])));
    }

    /** Los cierres anteriores, para que el dueño vea si los faltantes se repiten. */
    public function index(Request $request): JsonResponse
    {
        return response()->json(
            Shift::with(['user:id,name', 'closer:id,name'])
                ->where('restaurant_id', $request->input('restaurant_id'))
                ->whereNotNull('ended_at')
                ->latest('ended_at')
                ->limit(30)
                ->get()
                ->map(fn(Shift $s) => $this->presentar($s))
        );
    }

    private function presentar(Shift $s): array
    {
        return [
            'id'            => $s->id,
            'started_at'    => $s->started_at->toIso8601String(),
            'ended_at'      => $s->ended_at?->toIso8601String(),
            'opened_by'     => $s->user?->name,
            'closed_by'     => $s->closer?->name,
            'opening_cash'  => (float) $s->opening_cash,
            'counted_cash'  => (float) $s->counted_cash,
            'expected_cash' => (float) $s->expected_cash,
            'difference'    => (float) $s->difference,
            'totals'        => $s->totals ?? [],
            'notes'         => $s->notes,
        ];
    }

    private function abierto(int $restaurantId): ?Shift
    {
        return Shift::with('user:id,name')
            ->where('restaurant_id', $restaurantId)
            ->whereNull('ended_at')
            ->first();
    }

    private function pagos(Shift $turno, $hasta = null)
    {
        return Payment::where('restaurant_id', $turno->restaurant_id)
            ->where('created_at', '>=', $turno->started_at)
            ->where('created_at', '<=', $hasta ?? now());
    }
}
