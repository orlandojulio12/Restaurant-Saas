<?php

namespace Tests\Feature;

use App\Models\Ingredient;
use App\Models\IngredientBatch;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Lotes con vencimiento y rotación FEFO.
 */
class VencimientosTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private Ingredient $leche;

    protected function setUp(): void
    {
        parent::setUp();

        $plan = Plan::create(['name' => 'pro', 'display_name' => 'Pro', 'has_inventory' => true]);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'Mío', 'slug' => 'mio', 'timezone' => 'America/Bogota',
        ]);

        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Admin', 'email' => 'admin@test.com',
            'password' => 'password', 'role' => 'admin',
        ]));

        $this->leche = Ingredient::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Leche', 'unit' => 'l',
            'stock' => 0, 'min_stock' => 0, 'cost_per_unit' => 4000,
        ]);
    }

    public function test_las_salidas_gastan_primero_lo_que_vence_antes(): void
    {
        $this->entrada(10, $this->dia(8));
        $this->entrada(5, $this->dia(2));

        $this->movimiento(['type' => 'out', 'quantity' => 7])->assertCreated();

        // Del que vence en 2 días se gastan los 5; del otro, 2.
        $this->assertEquals([0, 8], IngredientBatch::orderBy('expires_on')->pluck('remaining')->map(fn($r) => (float) $r)->all());
        $this->assertEquals(8, (float) $this->leche->fresh()->stock);
    }

    public function test_lo_que_no_tiene_fecha_sale_antes_que_los_lotes(): void
    {
        $this->movimiento(['type' => 'in', 'quantity' => 4])->assertCreated();
        $this->entrada(6, $this->dia(3));

        $this->movimiento(['type' => 'out', 'quantity' => 5])->assertCreated();

        $this->assertEquals(5, (float) IngredientBatch::first()->remaining);
    }

    public function test_lista_lo_que_vence_pronto_y_lo_vencido(): void
    {
        $this->entrada(3, $this->dia(1));
        $this->entrada(3, $this->dia(20));
        IngredientBatch::create([
            'restaurant_id' => $this->restaurant->id, 'ingredient_id' => $this->leche->id,
            'quantity' => 2, 'remaining' => 2, 'expires_on' => $this->dia(-1), 'unit_cost' => 4000,
        ]);

        $this->getJson('/api/inventory/expiring?days=3')
            ->assertOk()
            ->assertJsonCount(2, 'batches')
            ->assertJsonPath('batches.0.days_left', -1)
            ->assertJsonPath('batches.1.days_left', 1)
            ->assertJsonPath('expired', 1)
            ->assertJsonPath('total_value', 20000);
    }

    public function test_tirar_un_lote_vencido_es_merma_de_ese_lote(): void
    {
        $this->entrada(4, $this->dia(1));
        $this->entrada(6, $this->dia(9));
        $tardio = IngredientBatch::orderByDesc('expires_on')->first();

        $this->postJson("/api/inventory/batches/{$tardio->id}/discard")
            ->assertCreated()
            ->assertJsonPath('movement.type', 'waste');

        $this->assertEquals(0, (float) $tardio->fresh()->remaining);
        $this->assertEquals(4, (float) IngredientBatch::orderBy('expires_on')->first()->remaining);
        $this->assertEquals(4, (float) $this->leche->fresh()->stock);

        $this->postJson("/api/inventory/batches/{$tardio->id}/discard")->assertStatus(422);
    }

    public function test_la_fecha_solo_va_en_las_entradas_y_no_en_el_pasado(): void
    {
        $this->movimiento(['type' => 'in', 'quantity' => 1, 'expires_on' => $this->dia(-2)])->assertStatus(422);
        $this->movimiento(['type' => 'out', 'quantity' => 1, 'expires_on' => $this->dia(2)])->assertStatus(422);
    }

    private function entrada(float $cantidad, string $vence)
    {
        return $this->movimiento(['type' => 'in', 'quantity' => $cantidad, 'expires_on' => $vence])->assertCreated();
    }

    private function movimiento(array $datos)
    {
        return $this->postJson("/api/ingredients/{$this->leche->id}/movement", $datos);
    }

    private function dia(int $desdeHoy): string
    {
        return $this->restaurant->localNow()->addDays($desdeHoy)->toDateString();
    }
}
