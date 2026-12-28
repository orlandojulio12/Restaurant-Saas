<?php

namespace App\Services;

use App\Events\LowStockAlert;
use App\Models\Ingredient;
use App\Models\IngredientBatch;
use App\Models\InventoryMovement;
use App\Models\Order;
use App\Models\Product;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

class InventoryService
{
    /** Tipos que restan stock. */
    private const SALIDAS = ['out', 'waste'];

    /**
     * Descuenta los ingredientes de los productos de una orden cerrada
     * y registra el movimiento correspondiente.
     *
     * Solo actúa si el plan del restaurante incluye inventario.
     */
    public function deductForOrder(Order $order): void
    {
        $order->loadMissing([
            'restaurant.plan',
            'items.product.productIngredients.ingredient',
        ]);

        if (!$order->restaurant?->plan?->has_inventory) {
            return;
        }

        /** @var Ingredient[] $bajoMinimo */
        $bajoMinimo = [];

        DB::transaction(function () use ($order, &$bajoMinimo) {
            foreach ($order->items as $item) {
                $product = $item->product;

                // La parte de un plato compartido no se cocina: el plato ya se
                // descuenta en la línea original.
                if (!$product || (int) $item->quantity === 0) {
                    continue;
                }

                foreach ($product->productIngredients as $pi) {
                    if (!$pi->ingredient) {
                        continue;
                    }

                    $movimiento = $this->aplicar(
                        ingredientId: $pi->ingredient->id,
                        type:         'out',
                        quantity:     (float) $pi->quantity * (int) $item->quantity,
                        reason:       "Orden #{$order->id} cerrada",
                        userId:       Auth::id(),
                        orderId:      $order->id,
                    );

                    if ($movimiento['bajo_minimo']) {
                        $bajoMinimo[$movimiento['ingrediente']->id] = $movimiento['ingrediente'];
                    }
                }
            }
        });

        // Fuera de la transacción: si se emitiera dentro, el listener podría
        // leer un stock que aún no está confirmado (o que termina revertido).
        foreach ($bajoMinimo as $ingredient) {
            event(new LowStockAlert($ingredient));
        }
    }

    /**
     * Registra un movimiento manual (entrada, salida, merma o ajuste).
     *
     * En 'adjustment' el stock resultante es $newStock —el conteo físico— y la
     * cantidad del movimiento queda como la diferencia observada.
     */
    public function registerMovement(
        Ingredient $ingredient,
        string $type,
        ?float $quantity = null,
        ?float $newStock = null,
        ?string $reason = null,
        ?float $unitCost = null,
        ?int $userId = null,
        ?string $expiresOn = null,
    ): InventoryMovement {
        $resultado = DB::transaction(fn() => $this->aplicar(
            ingredientId: $ingredient->id,
            type:         $type,
            quantity:     $quantity,
            newStock:     $newStock,
            reason:       $reason,
            unitCost:     $unitCost,
            userId:       $userId,
            expiresOn:    $expiresOn,
        ));

        if ($resultado['bajo_minimo']) {
            event(new LowStockAlert($resultado['ingrediente']));
        }

        return $resultado['movimiento'];
    }

    /**
     * Tira lo que queda de un lote vencido: merma «Se venció» por su resto.
     */
    public function discardBatch(IngredientBatch $batch, ?int $userId = null): InventoryMovement
    {
        $resultado = DB::transaction(function () use ($batch, $userId) {
            $lote     = IngredientBatch::lockForUpdate()->findOrFail($batch->id);
            $stock    = (float) Ingredient::findOrFail($lote->ingredient_id)->stock;
            $cantidad = min((float) $lote->remaining, $stock);

            $resultado = $this->aplicar(
                ingredientId: $lote->ingredient_id,
                type:         'waste',
                quantity:     $cantidad,
                reason:       'Se venció · lote del ' . $lote->expires_on->format('d/m'),
                unitCost:     (float) $lote->unit_cost,
                userId:       $userId,
                batchId:      $lote->id,
            );

            // Si el stock era menor que el lote, lo que falta ya no existía.
            $lote->refresh()->update(['remaining' => 0]);

            return $resultado;
        });

        if ($resultado['bajo_minimo']) {
            event(new LowStockAlert($resultado['ingrediente']));
        }

        return $resultado['movimiento'];
    }

    /**
     * Merma de un plato entero: se cayó, se quemó o lo devolvieron.
     *
     * En cocina la pérdida se piensa en platos, no en gramos. Contar a mano
     * cuánto arroz, pollo y salsa lleva una bandeja para registrar cada
     * ingrediente por separado es justo lo que hace que la merma no se anote.
     * Aquí se descuenta la receta completa, multiplicada por los platos.
     *
     * @return InventoryMovement[] uno por ingrediente de la receta
     */
    public function wasteProduct(Product $product, int $platos, string $motivo, ?int $userId = null): array
    {
        $product->loadMissing('productIngredients.ingredient');

        $bajoMinimo  = [];
        $movimientos = DB::transaction(function () use ($product, $platos, $motivo, $userId, &$bajoMinimo) {
            $hechos = [];

            foreach ($product->productIngredients as $pi) {
                if (!$pi->ingredient) {
                    continue;
                }

                $r = $this->aplicar(
                    ingredientId: $pi->ingredient->id,
                    type:         'waste',
                    quantity:     (float) $pi->quantity * $platos,
                    // El motivo va primero: es por lo que se agrupa el resumen.
                    reason:       "{$motivo} · {$product->name} ×{$platos}",
                    userId:       $userId,
                );

                $hechos[] = $r['movimiento'];

                if ($r['bajo_minimo']) {
                    $bajoMinimo[$r['ingrediente']->id] = $r['ingrediente'];
                }
            }

            return $hechos;
        });

        foreach ($bajoMinimo as $ingrediente) {
            event(new LowStockAlert($ingrediente));
        }

        return $movimientos;
    }

    /**
     * Lleva los lotes con fecha al paso del stock.
     *
     * Una entrada con fecha abre un lote. Lo que baja el stock —salida, merma o
     * un ajuste a la baja— se descuenta de los lotes por orden de vencimiento:
     * así lo que se gasta en cocina es, en el papel, lo que vence primero, que
     * es lo que se le pide al cocinero. Si el stock queda por debajo de lo que
     * suman los lotes, se recortan hasta cuadrar: el stock manda.
     */
    private function moverLotes(
        Ingredient $ingredient,
        string $type,
        float $antes,
        float $despues,
        ?float $unitCost,
        ?string $expiresOn,
        ?int $batchId = null,
    ): void {
        if ($type === 'in' && $expiresOn !== null) {
            IngredientBatch::create([
                'restaurant_id' => $ingredient->restaurant_id,
                'ingredient_id' => $ingredient->id,
                'quantity'      => $despues - $antes,
                'remaining'     => $despues - $antes,
                'expires_on'    => $expiresOn,
                'unit_cost'     => $unitCost ?? $ingredient->cost_per_unit ?? 0,
            ]);

            return;
        }

        $porGastar = $antes - $despues;

        if ($porGastar <= 0) {
            return;
        }

        $lotes = IngredientBatch::where('ingredient_id', $ingredient->id)
            ->where('remaining', '>', 0)
            // Al tirar un lote vencido se gasta ese, no el que FEFO elegiría.
            ->when($batchId, fn($q) => $q->orderByRaw('id = ? desc', [$batchId]))
            ->orderBy('expires_on')
            ->orderBy('id')
            ->lockForUpdate()
            ->get();

        // Lo que había antes de anotar vencimientos no tiene lote: es lo más
        // viejo que hay, así que sale primero, y después ya FEFO.
        $sinFecha  = $batchId ? 0 : max(0, $antes - (float) $lotes->sum('remaining'));
        $porGastar = max(0, $porGastar - $sinFecha);

        foreach ($lotes as $lote) {
            if ($porGastar <= 0) {
                break;
            }

            $toma = min((float) $lote->remaining, $porGastar);
            $lote->update(['remaining' => round((float) $lote->remaining - $toma, 3)]);
            $porGastar -= $toma;
        }
    }

    /**
     * Núcleo compartido: bloquea la fila, calcula el nuevo stock y deja el
     * movimiento registrado. Debe llamarse siempre dentro de una transacción.
     *
     * @return array{movimiento: InventoryMovement, ingrediente: Ingredient, bajo_minimo: bool}
     */
    private function aplicar(
        int $ingredientId,
        string $type,
        ?float $quantity = null,
        ?float $newStock = null,
        ?string $reason = null,
        ?float $unitCost = null,
        ?int $userId = null,
        ?int $orderId = null,
        ?string $expiresOn = null,
        ?int $batchId = null,
    ): array {
        // Bloqueo de fila: dos movimientos simultáneos no deben leer el mismo
        // stock previo y perder uno de los dos.
        $ingredient  = Ingredient::lockForUpdate()->findOrFail($ingredientId);
        $stockBefore = (float) $ingredient->stock;

        $stockAfter = match (true) {
            $type === 'adjustment'      => max(0, (float) $newStock),
            in_array($type, self::SALIDAS, true) => max(0, $stockBefore - (float) $quantity),
            default                     => $stockBefore + (float) $quantity,
        };

        // En un ajuste la "cantidad" es cuánto se movió respecto a lo que había.
        $cantidad = $type === 'adjustment'
            ? abs($stockAfter - $stockBefore)
            : (float) $quantity;

        // Una entrada con precio deja ese precio como el costo vigente: si el
        // proveedor subió el arroz, las recetas y el margen de cada plato lo
        // reflejan desde ya, sin que nadie tenga que editar el ingrediente.
        $cambios = ['stock' => $stockAfter];

        if ($type === 'in' && $unitCost !== null && $unitCost > 0) {
            $cambios['cost_per_unit'] = $unitCost;
        }

        $ingredient->update($cambios);

        $this->moverLotes($ingredient, $type, $stockBefore, $stockAfter, $unitCost, $expiresOn, $batchId);

        $movimiento = InventoryMovement::create([
            'restaurant_id' => $ingredient->restaurant_id,
            'ingredient_id' => $ingredient->id,
            'user_id'       => $userId,
            'type'          => $type,
            'quantity'      => $cantidad,
            'stock_before'  => $stockBefore,
            'stock_after'   => $stockAfter,
            'unit_cost'     => $unitCost ?? $ingredient->cost_per_unit ?? 0,
            'reason'        => $reason,
            'order_id'      => $orderId,
        ]);

        return [
            'movimiento'  => $movimiento,
            'ingrediente' => $ingredient,
            // Solo alerta al cruzar el umbral hacia abajo: si ya estaba bajo
            // mínimo, una entrada que no lo resuelve no dispara otro aviso.
            'bajo_minimo' => $stockAfter <= (float) $ingredient->min_stock && $stockAfter < $stockBefore,
        ];
    }
}
