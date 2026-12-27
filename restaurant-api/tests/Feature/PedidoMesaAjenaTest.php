<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\FoodCourt;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** El pedido del panel solo puede ir a una mesa del propio local. */
class PedidoMesaAjenaTest extends TestCase
{
    use RefreshDatabase;

    private Plan $plan;
    private Restaurant $restaurant;
    private Product $producto;

    protected function setUp(): void
    {
        parent::setUp();

        $this->plan       = Plan::create(['name' => 'pro', 'display_name' => 'Pro']);
        $this->restaurant = $this->restaurante('el-rincon');

        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos']);

        $this->producto = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Arepa', 'price' => 5000,
        ]);

        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id,
            'name' => 'Mozo', 'email' => 'mozo@test.com',
            'password' => 'password', 'role' => 'waiter',
        ]));
    }

    public function test_acepta_una_mesa_propia(): void
    {
        $mesa = $this->mesa(['restaurant_id' => $this->restaurant->id]);

        $this->pedirEn($mesa)->assertCreated();
    }

    public function test_rechaza_la_mesa_de_otro_restaurante(): void
    {
        $mesa = $this->mesa(['restaurant_id' => $this->restaurante('otro')->id]);

        $this->pedirEn($mesa)
            ->assertStatus(422)
            ->assertJsonValidationErrors(['table_id' => 'Esa mesa no es de este local.']);

        $this->assertDatabaseCount('orders', 0);
    }

    public function test_rechaza_una_mesa_de_plazoleta_aunque_sea_la_del_lote(): void
    {
        $lote = FoodCourt::create([
            'name' => 'El Lote', 'slug' => 'el-lote', 'join_code' => FoodCourt::nuevoCodigo(),
            'currency' => 'COP', 'timezone' => 'America/Bogota',
        ]);
        $this->restaurant->update(['food_court_id' => $lote->id]);

        $this->pedirEn($this->mesa(['food_court_id' => $lote->id]))
            ->assertStatus(422)
            ->assertJsonValidationErrors('table_id');

        $this->assertDatabaseCount('orders', 0);
    }

    private function pedirEn(RestaurantTable $mesa)
    {
        return $this->postJson('/api/orders', [
            'type'     => 'dine_in',
            'table_id' => $mesa->id,
            'items'    => [['product_id' => $this->producto->id, 'quantity' => 1]],
        ]);
    }

    private function mesa(array $dueno): RestaurantTable
    {
        return RestaurantTable::create($dueno + ['number' => '1', 'qr_code' => (string) Str::uuid()]);
    }

    private function restaurante(string $slug): Restaurant
    {
        return Restaurant::create([
            'plan_id' => $this->plan->id, 'name' => $slug, 'slug' => $slug,
            'currency' => 'COP', 'timezone' => 'America/Bogota',
        ]);
    }
}
