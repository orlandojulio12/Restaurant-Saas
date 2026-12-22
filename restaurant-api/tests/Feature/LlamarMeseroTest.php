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

    public function test_la_cocina_no_reinicia_el_codigo(): void
    {
        $codigo = $this->abrir();
        $this->comoMozo($this->restaurant, 'kitchen');

        $this->postJson("/api/tables/{$this->mesa->id}/reiniciar-codigo")->assertForbidden();

        $this->assertSame($codigo, $this->mesa->fresh()->session_code);
    }

    public function test_la_caja_puede_atender(): void
    {
        $this->mesa->update(['call_type' => 'bill', 'called_at' => now()]);
        $this->comoMozo($this->restaurant, 'cashier');

        $this->postJson("/api/tables/{$this->mesa->id}/atender")->assertOk();
    }

    public function test_cobrar_el_ultimo_pedido_suelto_cierra_la_mesa(): void
    {
        $pedido = $this->mesaConAviso(1)[0];

        $this->postJson('/api/payments', ['order_id' => $pedido->id, 'method' => 'cash', 'amount' => 25000])
            ->assertCreated();

        $this->assertMesaCerrada();
    }

    public function test_cobrar_uno_de_dos_pedidos_no_cierra_la_mesa(): void
    {
        $pedido = $this->mesaConAviso(2)[0];

        $this->postJson('/api/payments', ['order_id' => $pedido->id, 'method' => 'cash', 'amount' => 25000])
            ->assertCreated();

        $this->assertSame('bill', $this->mesa->fresh()->call_type);
        $this->assertNotNull($this->mesa->fresh()->session_code);
    }

    /** Solo cobrar cierra la mesa: que el mesero anule algo no echa a nadie. */
    public function test_cancelar_el_ultimo_pedido_conserva_codigo_y_aviso(): void
    {
        $pedido = $this->mesaConAviso(1)[0];

        $this->patchJson("/api/orders/{$pedido->id}/status", ['status' => 'cancelled'])->assertOk();

        $this->assertMesaSigueAbierta();
    }

    public function test_rechazar_la_unica_propuesta_conserva_codigo_y_aviso(): void
    {
        $pedido = $this->mesaConAviso(1)[0];
        $pedido->update(['status' => 'proposed']);

        $this->patchJson("/api/orders/{$pedido->id}/status", ['status' => 'cancelled'])->assertOk();

        $this->assertMesaSigueAbierta();
    }

    public function test_cancelar_uno_de_dos_pedidos_no_cierra_la_mesa(): void
    {
        $pedido = $this->mesaConAviso(2)[0];

        $this->patchJson("/api/orders/{$pedido->id}/status", ['status' => 'cancelled'])->assertOk();

        $this->assertSame('bill', $this->mesa->fresh()->call_type);
        $this->assertNotNull($this->mesa->fresh()->session_code);
    }

    public function test_cerrar_por_estado_el_ultimo_pedido_cierra_la_mesa(): void
    {
        $pedido = $this->mesaConAviso(1)[0];
        $pedido->update(['status' => 'delivered']);

        $this->patchJson("/api/orders/{$pedido->id}/status", ['status' => 'closed'])->assertOk();

        $this->assertMesaCerrada();
    }

    public function test_borrar_el_ultimo_pedido_conserva_codigo_y_aviso(): void
    {
        $pedido = $this->mesaConAviso(1)[0];

        $this->deleteJson("/api/orders/{$pedido->id}")->assertNoContent();

        $this->assertMesaSigueAbierta();
    }

    /** Ese pedido ya no contaba: el grupo que está ahora no pierde su código. */
    public function test_borrar_un_pedido_ya_cerrado_no_toca_la_mesa(): void
    {
        $viejo = $this->pedido(25000);
        $viejo->update(['status' => 'closed']);
        $codigo = $this->abrir();
        $this->comoMozo($this->restaurant);

        $this->deleteJson("/api/orders/{$viejo->id}")->assertNoContent();

        $this->assertSame($codigo, $this->mesa->fresh()->session_code);
    }

    /** Quien llama sigue sentado: el aviso no puede caducarle al minuto. */
    public function test_llamar_renueva_la_sesion(): void
    {
        $codigo = $this->abrir();
        $this->travel(29)->minutes();
        $this->llamar('waiter', $codigo)->assertOk();
        $this->travel(5)->minutes();

        $this->ver($codigo)->assertOk()->assertJsonPath('call_type', 'waiter');
    }

    public function test_el_septimo_aviso_en_un_minuto_da_429(): void
    {
        $codigo = $this->abrir();

        for ($i = 0; $i < 6; $i++) {
            $this->llamar('waiter', $codigo)->assertOk();
        }

        $this->llamar('waiter', $codigo)->assertStatus(429);
    }

    /** Mesa abierta, con pedidos y la cuenta pedida; deja la sesión del mozo. */
    /** Las mesas comparten el wifi del local, así que el cupo no puede ser por IP. */
    public function test_el_cupo_de_llamar_es_de_cada_mesa(): void
    {
        $codigo = $this->abrir();

        for ($i = 0; $i < 6; $i++) {
            $this->llamar('waiter', $codigo)->assertOk();
        }

        $otra = $this->otraMesa();
        $otra->update(['session_code' => '1234', 'session_opened_at' => now()]);

        $this->postJson("/api/menu/el-rincon/mesa/{$otra->qr_code}/llamar", ['type' => 'waiter', 'code' => '1234'])
            ->assertOk();
    }

    public function test_el_cupo_de_abrir_es_de_cada_mesa(): void
    {
        $this->abrir();

        for ($i = 0; $i < 9; $i++) {
            $this->postJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}/abrir")->assertStatus(409);
        }

        $this->postJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}/abrir")->assertStatus(429);
        $this->postJson("/api/menu/el-rincon/mesa/{$this->otraMesa()->qr_code}/abrir")->assertCreated();
    }

    private function otraMesa(): RestaurantTable
    {
        return RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '6', 'capacity' => 4,
            'qr_code' => Str::uuid()->toString(), 'status' => 'occupied',
        ]);
    }

    private function mesaConAviso(int $pedidos): array
    {
        $codigo = $this->abrir();
        $creados = array_map(fn() => $this->pedido(25000), range(1, $pedidos));
        $this->llamar('bill', $codigo)->assertOk();
        $this->comoMozo($this->restaurant);

        return $creados;
    }

    private function assertMesaSigueAbierta(): void
    {
        $mesa = $this->mesa->fresh();
        $this->assertNotNull($mesa->session_code);
        $this->assertSame('bill', $mesa->call_type);
        $this->assertNotNull($mesa->called_at);
    }

    private function assertMesaCerrada(): void
    {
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

    private function comoMozo(Restaurant $restaurant, string $rol = 'waiter'): void
    {
        Sanctum::actingAs(User::create([
            'restaurant_id' => $restaurant->id,
            'name' => 'Mozo', 'email' => "{$rol}{$restaurant->id}@test.com",
            'password' => 'password', 'role' => $rol,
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
