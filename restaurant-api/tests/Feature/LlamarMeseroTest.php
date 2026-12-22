<?php

namespace Tests\Feature;

use App\Events\TableStatusUpdated;
use App\Models\Order;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Llamar al mesero y pedir la cuenta desde el móvil, y lo que el panel hace con
 * ese aviso: atenderlo, o reiniciar el código de la mesa.
 */
class LlamarMeseroTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private RestaurantTable $mesa;

    protected function setUp(): void
    {
        parent::setUp();

        Event::fake([TableStatusUpdated::class]);

        $plan = Plan::create(['name' => 'pro', 'display_name' => 'Pro', 'max_daily_orders' => 0]);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'El Rincón', 'slug' => 'el-rincon',
            'timezone' => 'America/Bogota', 'is_active' => true,
        ]);

        $this->mesa = RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '5', 'capacity' => 4,
            'qr_code' => Str::uuid()->toString(), 'status' => 'occupied',
        ]);
    }

    public function test_llamar_al_mesero_guarda_el_aviso_y_emite(): void
    {
        $codigo = $this->abrir();

        $this->llamar('waiter', $codigo)
            ->assertOk()
            ->assertJsonPath('call_type', 'waiter')
            ->assertJsonStructure(['call_type', 'called_at']);

        $this->assertSame('waiter', $this->mesa->fresh()->call_type);
        $this->assertNotNull($this->mesa->fresh()->called_at);

        Event::assertDispatched(TableStatusUpdated::class, function (TableStatusUpdated $e) {
            $datos = $e->broadcastWith();

            return $datos['call_type'] === 'waiter' && $datos['called_at'] !== null;
        });
    }

    public function test_repetir_el_aviso_no_reemite(): void
    {
        $codigo = $this->abrir();

        $primera = $this->llamar('waiter', $codigo)->json('called_at');
        $this->travel(1)->minutes();

        // Tampoco se le reinicia el reloj al mesero.
        $this->llamar('waiter', $codigo)->assertOk()->assertJsonPath('called_at', $primera);

        Event::assertDispatchedTimes(TableStatusUpdated::class, 1);
    }

    public function test_la_cuenta_pisa_al_mesero(): void
    {
        $codigo = $this->abrir();

        $this->llamar('waiter', $codigo);
        $this->llamar('bill', $codigo)->assertOk()->assertJsonPath('call_type', 'bill');

        Event::assertDispatchedTimes(TableStatusUpdated::class, 2);
    }

    public function test_el_mesero_no_pisa_la_cuenta(): void
    {
        $codigo = $this->abrir();

        $this->llamar('bill', $codigo);
        $this->llamar('waiter', $codigo)->assertOk()->assertJsonPath('call_type', 'bill');

        $this->assertSame('bill', $this->mesa->fresh()->call_type);
        Event::assertDispatchedTimes(TableStatusUpdated::class, 1);
    }

    public function test_llamar_sin_codigo_da_403(): void
    {
        $this->abrir();

        $this->llamar('waiter')->assertForbidden()->assertJsonPath('error', 'codigo_mesa');

        $this->assertNull($this->mesa->fresh()->call_type);
        Event::assertNotDispatched(TableStatusUpdated::class);
    }

    public function test_con_el_ajuste_apagado_se_llama_sin_codigo(): void
    {
        RestaurantSetting::create([
            'restaurant_id' => $this->restaurant->id, 'key_name' => 'qr_table_code', 'value' => '0',
        ]);

        $this->llamar('bill')->assertOk()->assertJsonPath('call_type', 'bill');
    }

    public function test_tipo_invalido_da_422(): void
    {
        $codigo = $this->abrir();

        $this->llamar('cocinero', $codigo)->assertUnprocessable()->assertJsonValidationErrors('type');
    }

    /** La carta consulta la mesa en bucle; eso no puede gastarle el cupo a llamar. */
    public function test_llamar_no_comparte_cupo_con_la_consulta_del_menu(): void
    {
        $codigo = $this->abrir();

        for ($i = 0; $i < 8; $i++) {
            $this->getJson('/api/menu/el-rincon')->assertOk();
        }

        $this->llamar('waiter', $codigo)->assertOk();
    }

    public function test_atender_limpia_el_aviso(): void
    {
        $this->mesa->update(['call_type' => 'bill', 'called_at' => now()]);
        $this->comoMozo($this->restaurant);

        $this->postJson("/api/tables/{$this->mesa->id}/atender")
            ->assertOk()
            ->assertJsonPath('call_type', null)
            ->assertJsonPath('called_at', null);

        $this->assertNull($this->mesa->fresh()->call_type);
        $this->assertNull($this->mesa->fresh()->called_at);
        Event::assertDispatched(TableStatusUpdated::class);
    }

    public function test_no_se_atiende_mesa_de_otro_restaurante(): void
    {
        $this->mesa->update([
            'call_type' => 'waiter', 'called_at' => now(),
            'session_code' => '1234', 'session_opened_at' => now(),
        ]);

        $otro = Restaurant::create([
            'plan_id' => $this->restaurant->plan_id, 'name' => 'Ajeno', 'slug' => 'ajeno',
            'timezone' => 'America/Bogota', 'is_active' => true,
        ]);
        $this->comoMozo($otro);

        $this->postJson("/api/tables/{$this->mesa->id}/atender")->assertForbidden();
        $this->postJson("/api/tables/{$this->mesa->id}/reiniciar-codigo")->assertForbidden();

        $this->assertSame('waiter', $this->mesa->fresh()->call_type);
        $this->assertSame('1234', $this->mesa->fresh()->session_code);
    }

    public function test_reiniciar_codigo_permite_abrir_de_nuevo(): void
    {
        $this->abrir();
        $this->comoMozo($this->restaurant);

        $this->postJson("/api/tables/{$this->mesa->id}/reiniciar-codigo")
            ->assertOk()
            ->assertJsonPath('session_code', null);

        Event::assertDispatched(TableStatusUpdated::class);
        $this->abrir();
    }

    /** El siguiente grupo no hereda el bloqueo que se ganó el anterior. */
    public function test_reiniciar_codigo_quita_el_bloqueo(): void
    {
        $codigo = $this->abrir();

        for ($i = 0; $i < 5; $i++) {
            $this->ver($codigo === '0000' ? '0001' : '0000')->assertForbidden();
        }
        $this->ver($codigo)->assertStatus(429);

        $this->comoMozo($this->restaurant);
        $this->postJson("/api/tables/{$this->mesa->id}/reiniciar-codigo")->assertOk();

        $this->ver($this->abrir())->assertOk();
    }

    /** Ni los fallos sueltos: con cuatro heredados, el primer error bloquearía. */
    public function test_reiniciar_codigo_pone_a_cero_los_fallos(): void
    {
        $codigo = $this->abrir();

        for ($i = 0; $i < 4; $i++) {
            $this->ver($codigo === '0000' ? '0001' : '0000')->assertForbidden();
        }

        $this->comoMozo($this->restaurant);
        $this->postJson("/api/tables/{$this->mesa->id}/reiniciar-codigo")->assertOk();

        $nuevo = $this->abrir();
        $this->ver($nuevo === '0000' ? '0001' : '0000')->assertForbidden();
        $this->ver($nuevo)->assertOk();
    }

    public function test_cobro_total_limpia_codigo_y_aviso(): void
    {
        $codigo = $this->abrir();
        $this->pedido(25000);
        $this->pedido(50000);
        $this->llamar('bill', $codigo)->assertOk();
        $this->comoMozo($this->restaurant);

        $this->postJson("/api/payments/table/{$this->mesa->id}", ['method' => 'cash', 'amount' => 75000])
            ->assertCreated();

        $mesa = $this->mesa->fresh();
        $this->assertNull($mesa->session_code);
        $this->assertNull($mesa->session_opened_at);
        $this->assertNull($mesa->call_type);
        $this->assertNull($mesa->called_at);
        Event::assertDispatched(
            TableStatusUpdated::class,
            fn(TableStatusUpdated $e) => $e->broadcastWith()['call_type'] === null,
        );
    }

    public function test_cobro_parcial_conserva_codigo_y_aviso(): void
    {
        $codigo = $this->abrir();
        $ana = $this->pedido(25000);
        $this->pedido(50000);
        $this->llamar('bill', $codigo)->assertOk();
        $this->comoMozo($this->restaurant);

        $this->postJson("/api/payments/table/{$this->mesa->id}", [
            'method' => 'cash', 'amount' => 25000, 'order_ids' => [$ana->id],
        ])->assertCreated();

        $mesa = $this->mesa->fresh();
        $this->assertSame($codigo, $mesa->session_code);
        $this->assertSame('bill', $mesa->call_type);
        $this->assertNotNull($mesa->called_at);
    }

    public function test_table_resource_incluye_codigo_y_aviso(): void
    {
        $codigo = $this->abrir();
        $this->llamar('waiter', $codigo)->assertOk();
        $this->comoMozo($this->restaurant);

        $this->getJson('/api/tables')
            ->assertOk()
            ->assertJsonPath('0.session_code', $codigo)
            ->assertJsonPath('0.call_type', 'waiter')
            ->assertJsonStructure([['called_at']]);
    }

    /** El mesero no puede dictar un código que ya no abre nada. */
    public function test_table_resource_no_enseña_un_codigo_caducado(): void
    {
        $this->abrir();
        $this->travel(31)->minutes();
        $this->comoMozo($this->restaurant);

        $this->getJson('/api/tables')->assertOk()->assertJsonPath('0.session_code', null);
    }

    public function test_table_resource_mantiene_el_codigo_con_pedidos_activos(): void
    {
        $codigo = $this->abrir();
        $this->pedido(25000);
        $this->travel(2)->hours();
        $this->comoMozo($this->restaurant);

        $this->getJson('/api/tables')->assertOk()->assertJsonPath('0.session_code', $codigo);
    }

    private function abrir(): string
    {
        return $this->postJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}/abrir")
            ->assertCreated()
            ->json('code');
    }

    private function ver(string $codigo): TestResponse
    {
        return $this->getJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}?code={$codigo}");
    }

    private function llamar(string $tipo, ?string $codigo = null): TestResponse
    {
        return $this->postJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}/llamar", [
            'type' => $tipo,
            'code' => $codigo,
        ]);
    }

    private function comoMozo(Restaurant $restaurant): void
    {
        Sanctum::actingAs(User::create([
            'restaurant_id' => $restaurant->id,
            'name' => 'Mozo', 'email' => "mozo{$restaurant->id}@test.com",
            'password' => 'password', 'role' => 'waiter',
        ]));
    }

    private function pedido(float $total): Order
    {
        return Order::create([
            'restaurant_id' => $this->restaurant->id, 'table_id' => $this->mesa->id,
            'type' => 'dine_in', 'status' => 'pending', 'subtotal' => $total, 'total' => $total,
        ]);
    }
}
