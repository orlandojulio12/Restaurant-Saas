<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Ingredient;
use App\Models\InventoryMovement;
use App\Models\Plan;
use App\Models\Product;
use App\Models\ProductIngredient;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Merma en un toque: la de un plato entero descuenta su receta.
 */
class MermaTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private Product $bandeja;
    private Ingredient $arroz;
    private Ingredient $carne;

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

        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos']);

        $this->bandeja = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Bandeja Paisa', 'price' => 25000, 'cost' => 10000,
        ]);

        $this->arroz = Ingredient::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Arroz', 'unit' => 'kg',
            'stock' => 10, 'min_stock' => 1, 'cost_per_unit' => 4000,
        ]);

        $this->carne = Ingredient::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Carne', 'unit' => 'kg',
            'stock' => 5, 'min_stock' => 1, 'cost_per_unit' => 30000,
        ]);

        ProductIngredient::create(['product_id' => $this->bandeja->id, 'ingredient_id' => $this->arroz->id, 'quantity' => 0.2]);
        ProductIngredient::create(['product_id' => $this->bandeja->id, 'ingredient_id' => $this->carne->id, 'quantity' => 0.25]);
    }

    public function test_la_merma_de_un_plato_descuenta_toda_su_receta(): void
    {
        // 2 bandejas: 0,4 kg de arroz (1.600) + 0,5 kg de carne (15.000).
        $this->postJson("/api/products/{$this->bandeja->id}/waste", ['quantity' => 2, 'reason' => 'Se cayó'])
            ->assertCreated()
            ->assertJsonCount(2, 'movements')
            ->assertJsonPath('cost', 16600);

        $this->assertEqualsWithDelta(9.6, (float) $this->arroz->fresh()->stock, 0.0001);
        $this->assertEqualsWithDelta(4.5, (float) $this->carne->fresh()->stock, 0.0001);

        $this->assertSame(2, InventoryMovement::where('type', 'waste')->count());
        $this->assertSame('Se cayó · Bandeja Paisa ×2', InventoryMovement::first()->reason);
    }

    public function test_un_plato_sin_receta_no_registra_una_merma_vacia(): void
    {
        ProductIngredient::query()->delete();

        $this->postJson("/api/products/{$this->bandeja->id}/waste", ['quantity' => 1, 'reason' => 'Se cayó'])
            ->assertUnprocessable();

        $this->assertSame(0, InventoryMovement::count());
    }

    public function test_el_resumen_del_mes_suma_lo_perdido_por_motivo(): void
    {
        $this->postJson("/api/products/{$this->bandeja->id}/waste", ['quantity' => 1, 'reason' => 'Se cayó']);
        $this->postJson("/api/ingredients/{$this->arroz->id}/movement", ['type' => 'waste', 'quantity' => 1, 'reason' => 'Se venció']);
        $this->postJson("/api/ingredients/{$this->arroz->id}/movement", ['type' => 'out', 'quantity' => 1]);

        // Se cayó: 0,2 × 4.000 + 0,25 × 30.000 = 8.300. Se venció: 4.000.
        $this->getJson('/api/inventory/waste')
            ->assertOk()
            ->assertJsonPath('month_cost', 12300)
            ->assertJsonPath('month_count', 3)
            ->assertJsonPath('by_reason.0.reason', 'Se cayó')
            ->assertJsonPath('by_reason.0.cost', 8300)
            ->assertJsonPath('by_reason.1.reason', 'Se venció');
    }

    public function test_no_se_puede_registrar_merma_en_un_plato_ajeno(): void
    {
        $otro = Restaurant::create([
            'plan_id' => $this->restaurant->plan_id, 'name' => 'Ajeno', 'slug' => 'ajeno', 'timezone' => 'America/Bogota',
        ]);
        $categoria = Category::create(['restaurant_id' => $otro->id, 'name' => 'Platos']);
        $ajeno = Product::create([
            'restaurant_id' => $otro->id, 'category_id' => $categoria->id, 'name' => 'Otro', 'price' => 1000,
        ]);

        $this->postJson("/api/products/{$ajeno->id}/waste", ['quantity' => 1, 'reason' => 'Se cayó'])->assertForbidden();
    }

    public function test_sin_inventario_en_el_plan_no_hay_merma(): void
    {
        Plan::query()->update(['has_inventory' => false]);

        $this->postJson("/api/products/{$this->bandeja->id}/waste", ['quantity' => 1, 'reason' => 'Se cayó'])->assertForbidden();
        $this->getJson('/api/inventory/waste')->assertForbidden();
    }
}
