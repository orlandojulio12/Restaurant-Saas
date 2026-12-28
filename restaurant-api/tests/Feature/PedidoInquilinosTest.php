<?php

namespace Tests\Feature;

use App\Models\Additional;
use App\Models\AdditionalGroup;
use App\Models\Category;
use App\Models\Customer;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Un pedido no puede arrastrar clientes ni adicionales de otro local. */
class PedidoInquilinosTest extends TestCase
{
    use RefreshDatabase;

    private Plan $plan;
    private Restaurant $restaurant;
    private Restaurant $otro;
    private Product $producto;

    protected function setUp(): void
    {
        parent::setUp();

        $this->plan       = Plan::create(['name' => 'pro', 'display_name' => 'Pro', 'max_daily_orders' => 0]);
        $this->restaurant = $this->restaurante('el-rincon');
        $this->otro       = $this->restaurante('otro');

        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos']);

        $this->producto = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Arepa', 'price' => 5000,
        ]);
    }

    public function test_rechaza_el_cliente_de_otro_restaurante(): void
    {
        $this->comoMozo();

        $this->pedir(['customer_id' => $this->cliente($this->otro)->id])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['customer_id' => 'Ese cliente no es de este local.']);

        $this->assertDatabaseCount('orders', 0);
    }

    public function test_acepta_un_cliente_propio(): void
    {
        $this->comoMozo();
        $cliente = $this->cliente($this->restaurant);

        $this->pedir(['customer_id' => $cliente->id])->assertCreated();

        $this->assertDatabaseHas('orders', ['customer_id' => $cliente->id]);
    }

    public function test_rechaza_un_adicional_de_otro_restaurante(): void
    {
        $this->comoMozo();
        $propio = $this->adicional($this->restaurant);
        $ajeno  = $this->adicional($this->otro);

        $this->pedir(adicionales: [$propio->id, $ajeno->id])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['items' => 'Uno o más adicionales no pertenecen a este restaurante.']);

        // La excepción salta dentro de la transacción: nada queda a medias.
        $this->assertDatabaseCount('orders', 0);
        $this->assertDatabaseCount('order_items', 0);
        $this->assertDatabaseCount('order_item_additionals', 0);
    }

    public function test_acepta_un_adicional_propio_y_lo_cobra(): void
    {
        $this->comoMozo();

        $this->pedir(adicionales: [$this->adicional($this->restaurant)->id])
            ->assertCreated()
            ->assertJsonPath('total', fn($total) => (float) $total === 6500.0);
    }

    public function test_el_qr_publico_rechaza_un_adicional_de_otro_restaurante(): void
    {
        // El código de la mesa se prueba en CodigoMesaTest; aquí estorba.
        RestaurantSetting::create([
            'restaurant_id' => $this->restaurant->id, 'key_name' => 'qr_table_code', 'value' => '0',
        ]);

        $mesa = RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '1', 'qr_code' => (string) Str::uuid(),
        ]);

        $this->postJson('/api/orders/qr', [
            'restaurant_slug' => 'el-rincon',
            'qr_code'         => $mesa->qr_code,
            'items'           => [[
                'product_id'  => $this->producto->id,
                'quantity'    => 1,
                'additionals' => [$this->adicional($this->otro)->id],
            ]],
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['items' => 'Uno o más adicionales no pertenecen a este restaurante.']);

        $this->assertDatabaseCount('orders', 0);
    }

    private function pedir(array $extra = [], array $adicionales = [])
    {
        return $this->postJson('/api/orders', $extra + [
            'type'  => 'counter',
            'items' => [[
                'product_id'  => $this->producto->id,
                'quantity'    => 1,
                'additionals' => $adicionales,
            ]],
        ]);
    }

    private function comoMozo(): void
    {
        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id,
            'name' => 'Mozo', 'email' => 'mozo@test.com',
            'password' => 'password', 'role' => 'waiter',
        ]));
    }

    private function cliente(Restaurant $restaurante): Customer
    {
        return Customer::create([
            'restaurant_id' => $restaurante->id, 'name' => 'Ana', 'phone' => '3001234567',
        ]);
    }

    private function adicional(Restaurant $restaurante): Additional
    {
        $grupo = AdditionalGroup::create([
            'restaurant_id' => $restaurante->id, 'name' => 'Extras', 'selection_type' => 'multiple',
        ]);

        return Additional::create(['group_id' => $grupo->id, 'name' => 'Queso', 'extra_price' => 1500]);
    }

    private function restaurante(string $slug): Restaurant
    {
        return Restaurant::create([
            'plan_id' => $this->plan->id, 'name' => $slug, 'slug' => $slug,
            'currency' => 'COP', 'timezone' => 'America/Bogota', 'is_active' => true,
        ]);
    }
}
