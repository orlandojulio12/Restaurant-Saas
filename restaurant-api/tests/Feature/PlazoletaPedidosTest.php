<?php

namespace Tests\Feature;

use App\Events\OrderCreated;
use App\Events\OrderStatusUpdated;
use App\Events\TableStatusUpdated;
use App\Models\Category;
use App\Models\FoodCourt;
use App\Models\Order;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Fase 3 de la plazoleta: la carta del lote, el pedido partido por local, el
 * personal pidiendo en mesas compartidas y el cobro de cada local.
 */
class PlazoletaPedidosTest extends TestCase
{
    use RefreshDatabase;

    private FoodCourt $lote;
    private RestaurantTable $mesa;
    private Restaurant $localA;
    private Restaurant $localB;
    private Product $hamburguesa;
    private Product $sushi;

    protected function setUp(): void
    {
        parent::setUp();

        Event::fake([OrderCreated::class, OrderStatusUpdated::class, TableStatusUpdated::class]);

        $this->lote = FoodCourt::create([
            'name' => 'El Lote', 'slug' => 'el-lote', 'join_code' => FoodCourt::nuevoCodigo(),
        ]);

        $this->localA = $this->local('Burger', $this->lote);
        $this->localB = $this->local('Sushi', $this->lote);

        $this->hamburguesa = $this->producto($this->localA, 'Hamburguesa', 20000);
        $this->sushi       = $this->producto($this->localB, 'Rollo', 30000);

        $this->mesa = RestaurantTable::create([
            'food_court_id' => $this->lote->id, 'number' => '7', 'qr_code' => (string) Str::uuid(),
        ]);
    }

    public function test_la_carta_del_lote_lista_sus_locales_activos_y_la_mesa(): void
    {
        $this->local('Cerrado', $this->lote)->update(['is_active' => false]);
        $this->local('De otro lado', null);

        $this->getJson("/api/lote/el-lote?qr={$this->mesa->qr_code}")
            ->assertOk()
            ->assertJsonPath('food_court.name', 'El Lote')
            ->assertJsonPath('table.number', '7')
            ->assertJsonPath('table_code_required', true)
            ->assertJsonCount(2, 'locals')
            ->assertJsonPath('locals.0.name', 'Burger');
    }

    public function test_un_envio_con_platos_de_dos_locales_sale_en_un_pedido_por_local(): void
    {
        $codigo = $this->abrir();

        $respuesta = $this->postJson('/api/orders/lote', $this->envio($codigo, [
            ['product_id' => $this->hamburguesa->id, 'quantity' => 2],
            ['product_id' => $this->sushi->id, 'quantity' => 1],
        ]))->assertCreated()->assertJsonCount(2, 'orders');

        $this->assertSame(['proposed', 'proposed'], collect($respuesta->json('orders'))->pluck('status')->all());

        $deA = Order::where('restaurant_id', $this->localA->id)->sole();
        $deB = Order::where('restaurant_id', $this->localB->id)->sole();

        $this->assertSame('40000.00', (string) $deA->total);
        $this->assertSame('30000.00', (string) $deB->total);
        $this->assertSame($this->mesa->id, $deA->table_id);
        $this->assertSame('occupied', $this->mesa->fresh()->status);
        $this->assertSame('Ana', $deB->diner_name);
        $this->assertNull($deA->user_id);
    }

    public function test_sin_confirmacion_del_mesero_baja_directo_a_cocina(): void
    {
        $this->lote->update(['waiter_confirm' => false]);

        $this->postJson('/api/orders/lote', $this->envio($this->abrir(), [
            ['product_id' => $this->sushi->id, 'quantity' => 1],
        ]))->assertCreated()->assertJsonPath('orders.0.status', 'pending');
    }

    public function test_el_codigo_lo_decide_el_lote_y_no_el_local(): void
    {
        // Que el local lo tenga apagado no cambia nada: la mesa es del lote.
        RestaurantSetting::create([
            'restaurant_id' => $this->localA->id, 'key_name' => 'qr_table_code', 'value' => '0',
        ]);

        $this->postJson('/api/orders/lote', $this->envio(null, [
            ['product_id' => $this->hamburguesa->id, 'quantity' => 1],
        ]))->assertForbidden()->assertJsonPath('error', 'codigo_mesa');

        $this->lote->update(['table_code_required' => false]);

        $this->postJson('/api/orders/lote', $this->envio(null, [
            ['product_id' => $this->hamburguesa->id, 'quantity' => 1],
        ]))->assertCreated();
    }

    public function test_un_plato_de_un_local_de_fuera_no_entra_ni_deja_entrar_lo_demas(): void
    {
        $ajeno = $this->producto($this->local('Suelto', null), 'Arepa', 5000);

        $this->postJson('/api/orders/lote', $this->envio($this->abrir(), [
            ['product_id' => $this->hamburguesa->id, 'quantity' => 1],
            ['product_id' => $ajeno->id, 'quantity' => 1],
        ]))->assertUnprocessable();

        $this->assertSame(0, Order::count());
    }

    public function test_si_una_cocina_no_puede_no_sale_ningun_pedido(): void
    {
        $this->sushi->update(['preparation_time' => 40]);

        foreach (['express_mode' => '1', 'express_max_minutes' => '10'] as $clave => $valor) {
            RestaurantSetting::create(['restaurant_id' => $this->localB->id, 'key_name' => $clave, 'value' => $valor]);
        }

        $this->postJson('/api/orders/lote', $this->envio($this->abrir(), [
            ['product_id' => $this->hamburguesa->id, 'quantity' => 1],
            ['product_id' => $this->sushi->id, 'quantity' => 1],
        ]))->assertUnprocessable()
            ->assertJsonPath('error', 'menu_expreso')
            ->assertJsonPath('message', fn($m) => str_contains($m, 'La cocina de Sushi'));

        $this->assertSame(0, Order::count());
    }

    public function test_la_cuenta_de_la_mesa_junta_los_locales_y_dice_de_cual_es_cada_ronda(): void
    {
        $codigo = $this->abrir();

        $this->postJson('/api/orders/lote', $this->envio($codigo, [
            ['product_id' => $this->hamburguesa->id, 'quantity' => 1],
            ['product_id' => $this->sushi->id, 'quantity' => 1],
        ]))->assertCreated();

        $this->getJson("/api/lote/el-lote/mesa/{$this->mesa->qr_code}")->assertForbidden();

        $cuenta = $this->getJson("/api/lote/el-lote/mesa/{$this->mesa->qr_code}?code={$codigo}")
            ->assertOk()
            ->assertJsonPath('total', 50000)
            ->assertJsonCount(2, 'orders');

        $this->assertEqualsCanonicalizing(['Burger', 'Sushi'], collect($cuenta->json('orders'))->pluck('restaurant.name')->all());
    }

    public function test_llamar_al_mesero_desde_la_carta_del_lote(): void
    {
        $codigo = $this->abrir();

        $this->postJson("/api/lote/el-lote/mesa/{$this->mesa->qr_code}/llamar", ['type' => 'bill', 'code' => $codigo])
            ->assertOk()
            ->assertJsonPath('call_type', 'bill');

        Event::assertDispatched(TableStatusUpdated::class);
    }

    public function test_el_mesero_de_un_local_pide_en_una_mesa_compartida_de_su_lote(): void
    {
        Sanctum::actingAs($this->usuario($this->localA, 'waiter'));

        $this->postJson('/api/orders', [
            'type' => 'dine_in', 'table_id' => $this->mesa->id,
            'items' => [['product_id' => $this->hamburguesa->id, 'quantity' => 1]],
        ])->assertCreated();

        $otroLote = FoodCourt::create(['name' => 'Otro', 'slug' => 'otro', 'join_code' => FoodCourt::nuevoCodigo()]);
        $deFuera = $this->local('Fuera', $otroLote);
        Sanctum::actingAs($this->usuario($deFuera, 'waiter'));

        $this->postJson('/api/orders', [
            'type' => 'dine_in', 'table_id' => $this->mesa->id,
            'items' => [['product_id' => $this->producto($deFuera, 'X', 1000)->id, 'quantity' => 1]],
        ])->assertUnprocessable()->assertJsonValidationErrors('table_id');
    }

    public function test_el_pedido_cruzado_es_del_otro_local_y_solo_si_el_lote_lo_permite(): void
    {
        $mesero = $this->usuario($this->localA, 'waiter');
        Sanctum::actingAs($mesero);

        $cruzado = fn() => $this->postJson('/api/orders', [
            'type' => 'dine_in', 'table_id' => $this->mesa->id, 'restaurant_slug' => $this->localB->slug,
            'notes' => 'sin wasabi',
            'items' => [['product_id' => $this->sushi->id, 'quantity' => 1]],
        ]);

        $cruzado()->assertCreated();

        $pedido = Order::sole();
        $this->assertSame($this->localB->id, $pedido->restaurant_id);
        $this->assertNull($pedido->user_id);
        $this->assertSame("Tomado por {$mesero->name} de Burger · sin wasabi", $pedido->notes);

        $this->lote->update(['staff_cross_orders' => false]);

        $cruzado()->assertUnprocessable()->assertJsonValidationErrors('restaurant_slug');
    }

    public function test_cada_local_cobra_solo_lo_suyo_y_la_mesa_sigue_abierta_para_el_otro(): void
    {
        $this->lote->update(['waiter_confirm' => false]);
        $codigo = $this->abrir();

        $this->postJson('/api/orders/lote', $this->envio($codigo, [
            ['product_id' => $this->hamburguesa->id, 'quantity' => 1],
            ['product_id' => $this->sushi->id, 'quantity' => 1],
        ]))->assertCreated();

        Sanctum::actingAs($this->usuario($this->localA, 'cashier'));

        $this->getJson("/api/tables/{$this->mesa->id}/orders")
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.total', '20000.00');

        $this->postJson("/api/payments/table/{$this->mesa->id}", ['method' => 'cash', 'amount' => 20000])
            ->assertCreated()
            ->assertJsonPath('total', 20000);

        $this->assertSame('closed', Order::where('restaurant_id', $this->localA->id)->value('status'));
        $this->assertSame('pending', Order::where('restaurant_id', $this->localB->id)->value('status'));
        // Lo del otro local sigue sin pagar: el grupo sigue sentado con su código.
        $this->assertSame($codigo, $this->mesa->fresh()->session_code);
        $this->assertSame('occupied', $this->mesa->fresh()->status);
    }

    /** @param array<int, array{product_id:int, quantity:int}> $items */
    private function envio(?string $codigo, array $items): array
    {
        return [
            'food_court_slug' => 'el-lote', 'qr_code' => $this->mesa->qr_code,
            'code' => $codigo, 'diner_name' => 'Ana', 'items' => $items,
        ];
    }

    private function abrir(): string
    {
        return $this->postJson("/api/lote/el-lote/mesa/{$this->mesa->qr_code}/abrir")
            ->assertCreated()
            ->json('code');
    }

    private function local(string $nombre, ?FoodCourt $lote): Restaurant
    {
        $plan = Plan::firstOrCreate(['name' => 'pro'], ['display_name' => 'Pro', 'max_daily_orders' => 0]);

        return Restaurant::create([
            'plan_id' => $plan->id, 'food_court_id' => $lote?->id,
            'name' => $nombre, 'slug' => Str::slug($nombre) . '-' . Str::random(4), 'is_active' => true,
        ]);
    }

    private function producto(Restaurant $local, string $nombre, int $precio): Product
    {
        $categoria = Category::create(['restaurant_id' => $local->id, 'name' => 'Carta', 'is_active' => true]);

        return Product::create([
            'restaurant_id' => $local->id, 'category_id' => $categoria->id,
            'name' => $nombre, 'price' => $precio, 'cost' => 0, 'is_available' => true,
        ]);
    }

    private function usuario(Restaurant $local, string $rol): User
    {
        return User::create([
            'restaurant_id' => $local->id, 'name' => ucfirst($rol) . ' ' . Str::random(3),
            'email' => Str::random(10) . '@test.com', 'password' => 'password', 'role' => $rol,
        ]);
    }
}
