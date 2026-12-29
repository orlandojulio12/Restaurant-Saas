<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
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

/**
 * Cuellos de botella en la cocina y menú exprés.
 */
class CargaCocinaTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private RestaurantTable $mesa;
    private Product $rapido;
    private Product $lento;

    protected function setUp(): void
    {
        parent::setUp();

        $plan = Plan::create(['name' => 'pro', 'display_name' => 'Pro', 'max_daily_orders' => 0]);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'El Rincón', 'slug' => 'el-rincon',
            'timezone' => 'America/Bogota', 'is_active' => true,
        ]);

        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos', 'is_active' => true]);

        $this->rapido = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Empanada', 'price' => 3000, 'preparation_time' => 5,
        ]);
        $this->lento = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Sancocho', 'price' => 20000, 'preparation_time' => 35,
        ]);

        $this->mesa = RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '5', 'capacity' => 4,
            'qr_code' => Str::uuid()->toString(),
        ]);

        $this->ajuste('qr_table_code', '0');

        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Admin', 'email' => 'admin@test.com',
            'password' => 'password', 'role' => 'admin',
        ]));
    }

    public function test_sin_pedidos_la_cocina_va_normal(): void
    {
        $this->getJson('/api/kitchen/load')
            ->assertOk()
            ->assertJsonPath('level', 'normal')
            ->assertJsonPath('queue', 0)
            ->assertJsonPath('avg_ready_minutes', null);
    }

    public function test_un_pedido_esperando_demasiado_la_satura(): void
    {
        // Umbral 20: un pedido con 35 minutos en cola pasa de 1,5 × 20.
        $this->pedido('pending', haceMinutos: 35);
        $this->pedido('preparing', haceMinutos: 5);

        $this->getJson('/api/kitchen/load')
            ->assertJsonPath('level', 'saturada')
            ->assertJsonPath('queue', 2)
            ->assertJsonPath('preparing', 1)
            ->assertJsonPath('oldest_minutes', 35);
    }

    public function test_el_promedio_de_la_ultima_hora_sale_de_lo_que_ya_salio(): void
    {
        // Dos pedidos que tardaron 16 y 18 minutos: promedio 17, por encima del 75 % de 20.
        $this->pedido('ready', haceMinutos: 20, tardo: 16);
        $this->pedido('ready', haceMinutos: 30, tardo: 18);

        $this->getJson('/api/kitchen/load')
            ->assertJsonPath('avg_ready_minutes', 17)
            ->assertJsonPath('ready_last_hour', 2)
            ->assertJsonPath('level', 'cargada');
    }

    public function test_el_menu_expreso_esconde_los_platos_lentos_de_la_carta(): void
    {
        $this->getJson('/api/menu/el-rincon')->assertJsonCount(2, 'categories.0.products')->assertJsonPath('express', false);

        $this->putJson('/api/settings', ['settings' => ['express_mode' => true, 'express_max_minutes' => 10]])->assertOk();

        $this->getJson('/api/menu/el-rincon')
            ->assertJsonPath('express', true)
            ->assertJsonCount(1, 'categories.0.products')
            ->assertJsonPath('categories.0.products.0.name', 'Empanada');
    }

    public function test_con_el_menu_expreso_no_se_pide_un_plato_lento_desde_el_qr(): void
    {
        $this->ajuste('express_mode', '1');

        $this->postJson('/api/orders/qr', [
            'restaurant_slug' => 'el-rincon',
            'qr_code'         => $this->mesa->qr_code,
            'items'           => [['product_id' => $this->lento->id, 'quantity' => 1]],
        ])->assertStatus(422)->assertJsonPath('error', 'menu_expreso');

        $this->postJson('/api/orders/qr', [
            'restaurant_slug' => 'el-rincon',
            'qr_code'         => $this->mesa->qr_code,
            'items'           => [['product_id' => $this->rapido->id, 'quantity' => 1]],
        ])->assertCreated();
    }

    private function pedido(string $estado, int $haceMinutos, ?int $tardo = null): Order
    {
        $order = Order::create([
            'restaurant_id' => $this->restaurant->id, 'type' => 'counter', 'status' => $estado,
            'subtotal' => 1000, 'total' => 1000,
        ]);

        $creado = now()->subMinutes($haceMinutos);
        $order->forceFill([
            'created_at' => $creado,
            'ready_at'   => $tardo !== null ? $creado->copy()->addMinutes($tardo) : null,
        ])->save();

        return $order;
    }

    private function ajuste(string $clave, string $valor): void
    {
        RestaurantSetting::updateOrCreate(
            ['restaurant_id' => $this->restaurant->id, 'key_name' => $clave],
            ['value' => $valor],
        );
    }
}
