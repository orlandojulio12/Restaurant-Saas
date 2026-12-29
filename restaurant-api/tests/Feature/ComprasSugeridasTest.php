<?php

namespace Tests\Feature;

use App\Models\Ingredient;
use App\Models\InventoryMovement;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Compras sugeridas: cuánto pedir para cubrir los próximos días.
 */
class ComprasSugeridasTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;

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
    }

    public function test_sugiere_lo_que_falta_para_cubrir_los_dias_y_el_minimo(): void
    {
        // 28 kg en cuatro semanas = 1 kg al día. Para 7 días: 7 + 2 de mínimo = 9; hay 3.
        $arroz = $this->ingrediente('Arroz', stock: 3, minimo: 2, costo: 4000);
        $this->consumo($arroz, 28);

        $this->getJson('/api/inventory/purchases?days=7')
            ->assertOk()
            ->assertJsonPath('items.0.name', 'Arroz')
            ->assertJsonPath('items.0.daily_use', 1)
            ->assertJsonPath('items.0.days_left', 3)
            ->assertJsonPath('items.0.suggested', 6)
            ->assertJsonPath('items.0.cost', 24000)
            ->assertJsonPath('total_cost', 24000);
    }

    public function test_lo_que_alcanza_no_se_sugiere(): void
    {
        $sal = $this->ingrediente('Sal', stock: 50, minimo: 1, costo: 1000);
        $this->consumo($sal, 2.8);

        $this->getJson('/api/inventory/purchases?days=7')->assertOk()->assertJsonCount(0, 'items');
    }

    public function test_sin_consumo_y_bajo_el_minimo_lo_lleva_al_doble_del_minimo(): void
    {
        $this->ingrediente('Azafrán', stock: 1, minimo: 2, costo: 10000);

        $this->getJson('/api/inventory/purchases')
            ->assertOk()
            ->assertJsonPath('items.0.suggested', 3)
            ->assertJsonPath('items.0.days_left', null);
    }

    public function test_lo_que_se_acaba_antes_va_primero(): void
    {
        $this->consumo($this->ingrediente('Papa', stock: 10, minimo: 1, costo: 2000), 28);  // 10 días
        $this->consumo($this->ingrediente('Carne', stock: 2, minimo: 1, costo: 30000), 28); // 2 días

        $this->getJson('/api/inventory/purchases?days=15')
            ->assertOk()
            ->assertJsonPath('items.0.name', 'Carne')
            ->assertJsonPath('items.1.name', 'Papa');
    }

    public function test_las_entradas_y_el_consumo_viejo_no_cuentan(): void
    {
        $arroz = $this->ingrediente('Arroz', stock: 3, minimo: 2, costo: 4000);
        $this->movimiento($arroz, 'in', 50);
        $this->movimiento($arroz, 'out', 100, hace: 40);

        // Sin consumo reciente y por encima del mínimo: nada que comprar.
        $this->getJson('/api/inventory/purchases')->assertOk()->assertJsonCount(0, 'items');
    }

    private function ingrediente(string $nombre, float $stock, float $minimo, float $costo): Ingredient
    {
        return Ingredient::create([
            'restaurant_id' => $this->restaurant->id, 'name' => $nombre, 'unit' => 'kg',
            'stock' => $stock, 'min_stock' => $minimo, 'cost_per_unit' => $costo,
        ]);
    }

    private function consumo(Ingredient $i, float $cantidad): void
    {
        $this->movimiento($i, 'out', $cantidad, hace: 3);
    }

    private function movimiento(Ingredient $i, string $tipo, float $cantidad, int $hace = 1): void
    {
        $m = InventoryMovement::create([
            'restaurant_id' => $this->restaurant->id, 'ingredient_id' => $i->id, 'type' => $tipo,
            'quantity' => $cantidad, 'stock_before' => 0, 'stock_after' => 0, 'unit_cost' => $i->cost_per_unit,
        ]);
        $m->forceFill(['created_at' => now()->subDays($hace)])->save();
    }
}
