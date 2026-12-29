<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * El panel reenvía al volver la señal los pedidos que tomó sin conexión. Si el
 * primer envío llegó y solo se perdió la respuesta, el reintento no debe
 * mandar otro pedido a la cocina.
 */
class PedidoSinConexionTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private Product $producto;

    protected function setUp(): void
    {
        parent::setUp();

        Carbon::setTestNow(Carbon::parse('2026-08-16 12:00', 'America/Bogota')->utc());

        $plan = Plan::create([
            'name' => 'free', 'display_name' => 'Gratis',
            'max_tables' => 0, 'max_products' => 0, 'max_daily_orders' => 1,
        ]);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'Mío', 'slug' => 'mio', 'timezone' => 'America/Bogota',
        ]);

        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id,
            'name' => 'Mozo', 'email' => 'mozo@test.com',
            'password' => 'password', 'role' => 'waiter',
        ]));

        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos']);
        $this->producto = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Ajiaco', 'price' => 18000,
        ]);
    }

    private function pedir(?string $uuid)
    {
        return $this->postJson('/api/orders', [
            'type'        => 'counter',
            'client_uuid' => $uuid,
            'items'       => [['product_id' => $this->producto->id, 'quantity' => 2]],
        ]);
    }

    public function test_el_reintento_devuelve_el_mismo_pedido_sin_duplicarlo(): void
    {
        $uuid = (string) Str::uuid();

        $primero = $this->pedir($uuid)->assertCreated()->json('id');

        // El plan solo admite un pedido al día: repetir no es pedir otra vez.
        $this->pedir($uuid)
            ->assertOk()
            ->assertJsonPath('id', $primero)
            ->assertJsonPath('items.0.quantity', 2);

        $this->assertSame(1, Order::count());
        $this->assertSame($uuid, Order::sole()->client_uuid);
    }

    public function test_sin_identificador_todo_sigue_igual(): void
    {
        $this->pedir(null)->assertCreated();
        $this->assertNull(Order::sole()->client_uuid);
    }

    public function test_el_identificador_tiene_que_ser_un_uuid(): void
    {
        $this->pedir('cualquier-cosa')->assertUnprocessable()->assertJsonValidationErrors('client_uuid');
    }

    public function test_no_devuelve_el_pedido_de_otro_restaurante_con_el_mismo_uuid(): void
    {
        $uuid = (string) Str::uuid();

        $otro = Restaurant::create(['plan_id' => $this->restaurant->plan_id, 'name' => 'Otro', 'slug' => 'otro']);
        $ajeno = Order::create([
            'restaurant_id' => $otro->id, 'type' => 'counter', 'status' => 'pending',
            'client_uuid' => $uuid, 'subtotal' => 0, 'tax_amount' => 0, 'discount_amount' => 0, 'total' => 0,
        ]);

        $id = $this->pedir($uuid)->assertCreated()->json('id');

        $this->assertNotSame($ajeno->id, $id);
        $this->assertSame($this->restaurant->id, Order::find($id)->restaurant_id);
    }
}
