<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Ingredient;
use App\Models\Plan;
use App\Models\Product;
use App\Models\ProductIngredient;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Margen en rojo: platos cuyos ingredientes se comen demasiado del precio.
 */
class MargenTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private Ingredient $carne;
    private Product $bandeja;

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
            'name' => 'Bandeja', 'price' => 25000,
        ]);
        Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Gaseosa', 'price' => 4000,
        ]);

        $this->carne = Ingredient::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Carne', 'unit' => 'kg',
            'stock' => 10, 'min_stock' => 1, 'cost_per_unit' => 30000,
        ]);

        // 0,25 kg × 30.000 = 7.500 sobre 25.000 = 30 %.
        ProductIngredient::create(['product_id' => $this->bandeja->id, 'ingredient_id' => $this->carne->id, 'quantity' => 0.25]);
    }

    public function test_un_plato_dentro_del_objetivo_no_sale_en_rojo(): void
    {
        $this->getJson('/api/inventory/margins')
            ->assertOk()
            ->assertJsonPath('target', 35)
            ->assertJsonPath('red_count', 0)
            // Solo los que tienen receta: la gaseosa no.
            ->assertJsonCount(1, 'products')
            ->assertJsonPath('products.0.food_cost', 30)
            ->assertJsonPath('products.0.margin', 17500)
            ->assertJsonPath('products.0.suggested_price', null);
    }

    public function test_una_compra_mas_cara_lo_pone_en_rojo_y_sugiere_precio(): void
    {
        // El proveedor sube la carne: la entrada con precio actualiza el costo.
        $this->postJson("/api/ingredients/{$this->carne->id}/movement", [
            'type' => 'in', 'quantity' => 5, 'unit_cost' => 40000,
        ])->assertCreated();

        $this->assertEquals(40000, $this->carne->fresh()->cost_per_unit);

        // 0,25 × 40.000 = 10.000 sobre 25.000 = 40 %. Al 35 %: 28.571 → 28.600.
        $this->getJson('/api/inventory/margins')
            ->assertOk()
            ->assertJsonPath('red_count', 1)
            ->assertJsonPath('products.0.is_red', true)
            ->assertJsonPath('products.0.food_cost', 40)
            ->assertJsonPath('products.0.suggested_price', 28600);
    }

    public function test_una_entrada_sin_precio_no_toca_el_costo(): void
    {
        $this->postJson("/api/ingredients/{$this->carne->id}/movement", ['type' => 'in', 'quantity' => 5])
            ->assertCreated();

        $this->assertEquals(30000, $this->carne->fresh()->cost_per_unit);
    }

    public function test_el_objetivo_se_ajusta_desde_los_ajustes(): void
    {
        $this->putJson('/api/settings', ['settings' => ['food_cost_target' => 25]])->assertOk();

        $this->getJson('/api/inventory/margins')
            ->assertJsonPath('target', 25)
            ->assertJsonPath('red_count', 1);
    }
}
