<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Payment;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Propina voluntaria al cobrar.
 *
 * Va aparte del importe del pedido, de forma que cada pago cumpla
 * amount - change_amount - tip_amount = total del pedido.
 */
class PropinaTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private RestaurantTable $mesa;
    private Product $producto;

    protected function setUp(): void
    {
        parent::setUp();

        $plan = Plan::create(['name' => 'pro', 'display_name' => 'Pro']);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'Mío', 'slug' => 'mio', 'timezone' => 'America/Bogota',
        ]);

        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Admin', 'email' => 'admin@test.com',
            'password' => 'password', 'role' => 'admin',
        ]));

        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos']);

        $this->producto = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Bandeja Paisa', 'price' => 25000, 'cost' => 10000,
        ]);

        $this->mesa = RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '5', 'capacity' => 4,
            'qr_code' => Str::uuid()->toString(), 'status' => 'occupied',
        ]);
    }

    public function test_la_propina_va_en_el_ultimo_pago_y_el_vuelto_la_descuenta(): void
    {
        $ana  = $this->pedido(30000);
        $luis = $this->pedido(50000);

        // 80.000 + 8.000 de propina = 88.000; paga con 100.000.
        $this->postJson("/api/payments/table/{$this->mesa->id}", [
            'method' => 'cash', 'amount' => 100000, 'tip' => 8000,
        ])
            ->assertCreated()
            ->assertJsonPath('tip', 8000)
            ->assertJsonPath('change', 12000);

        $primero = Payment::where('order_id', $ana->id)->sole();
        $ultimo  = Payment::where('order_id', $luis->id)->sole();

        $this->assertEquals(0, $primero->tip_amount);
        $this->assertEquals(8000, $ultimo->tip_amount);

        foreach ([$primero, $ultimo] as $pago) {
            $this->assertEquals(
                (float) $pago->order->total,
                (float) $pago->amount - (float) $pago->change_amount - (float) $pago->tip_amount,
            );
        }
    }

    public function test_si_no_alcanza_para_la_propina_no_se_cobra(): void
    {
        $this->pedido(30000);

        $this->postJson("/api/payments/table/{$this->mesa->id}", [
            'method' => 'cash', 'amount' => 31000, 'tip' => 3000,
        ])
            ->assertUnprocessable()
            ->assertJsonPath('tip', 3000);

        $this->assertSame(0, Payment::count());
    }

    public function test_sin_propina_el_cobro_es_el_de_siempre(): void
    {
        $this->pedido(30000);

        $this->postJson("/api/payments/table/{$this->mesa->id}", ['method' => 'cash', 'amount' => 30000])
            ->assertCreated()
            ->assertJsonPath('tip', 0)
            ->assertJsonPath('change', 0);
    }

    public function test_el_cobro_suelto_tambien_acepta_propina(): void
    {
        $pedido = $this->pedido(30000);

        $this->postJson('/api/payments', [
            'order_id' => $pedido->id, 'method' => 'cash', 'amount' => 40000, 'tip' => 3000,
        ])->assertCreated();

        $pago = Payment::sole();
        $this->assertEquals(3000, $pago->tip_amount);
        $this->assertEquals(7000, $pago->change_amount);
    }

    public function test_la_propina_no_cuenta_como_venta(): void
    {
        $this->pedido(30000);

        $this->postJson("/api/payments/table/{$this->mesa->id}", ['method' => 'card', 'amount' => 33000, 'tip' => 3000])
            ->assertCreated();

        // La venta del día sale de los pedidos cerrados, no de los pagos.
        $this->assertEquals(30000, Order::where('status', 'closed')->sum('total'));
    }

    public function test_el_restaurante_sugiere_el_diez_por_ciento_y_lo_puede_cambiar(): void
    {
        $this->getJson('/api/settings')->assertOk()->assertJsonPath('settings.tip_percent', 10);

        $this->putJson('/api/settings', ['settings' => ['tip_percent' => 0]])->assertOk();
        $this->getJson('/api/settings')->assertJsonPath('settings.tip_percent', 0);

        $this->putJson('/api/settings', ['settings' => ['tip_percent' => 50]])->assertUnprocessable();
    }

    private function pedido(float $total): Order
    {
        $order = Order::create([
            'restaurant_id' => $this->restaurant->id, 'table_id' => $this->mesa->id,
            'type' => 'dine_in', 'status' => 'delivered', 'subtotal' => $total, 'total' => $total,
        ]);

        OrderItem::create([
            'order_id' => $order->id, 'product_id' => $this->producto->id, 'product_name' => $this->producto->name,
            'unit_price' => $total, 'quantity' => 1, 'subtotal' => $total,
        ]);

        return $order;
    }
}
