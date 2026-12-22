<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Models\RestaurantTable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * El código de 4 cifras de la mesa.
 *
 * El QR está impreso a la vista de cualquiera, así que por sí solo no demuestra
 * que alguien esté sentado. El primero que escanea abre la mesa y recibe un
 * código; quien llega después tiene que escribirlo.
 */
class CodigoMesaTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private RestaurantTable $mesa;

    protected function setUp(): void
    {
        parent::setUp();

        $plan = Plan::create(['name' => 'pro', 'display_name' => 'Pro', 'max_daily_orders' => 0]);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'El Rincón', 'slug' => 'el-rincon',
            'timezone' => 'America/Bogota', 'is_active' => true,
        ]);

        $this->mesa = RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '5', 'capacity' => 4,
            'qr_code' => Str::uuid()->toString(), 'status' => 'available',
        ]);

        RestaurantSetting::create([
            'restaurant_id' => $this->restaurant->id, 'key_name' => 'qr_confirm', 'value' => '0',
        ]);
    }

    public function test_abrir_mesa_libre_devuelve_codigo_de_4_cifras(): void
    {
        $codigo = $this->abrir()->assertCreated()->json('code');

        $this->assertMatchesRegularExpression('/^\d{4}$/', $codigo);
        $this->assertSame($codigo, $this->mesa->fresh()->session_code);
        $this->assertNotNull($this->mesa->fresh()->session_opened_at);
    }

    public function test_abrir_mesa_ya_abierta_devuelve_409_sin_codigo(): void
    {
        $codigo = $this->abrir()->json('code');

        $this->abrir()
            ->assertStatus(409)
            ->assertJsonPath('error', 'mesa_abierta')
            ->assertJsonMissingPath('code');

        $this->assertSame($codigo, $this->mesa->fresh()->session_code);
    }

    public function test_codigo_caduca_a_los_30_min_sin_pedidos(): void
    {
        $this->abrir()->assertCreated();
        $primeraApertura = $this->mesa->fresh()->session_opened_at;

        // Un aviso pendiente es de la sesión vieja: se va con ella.
        $this->mesa->update(['call_type' => 'waiter', 'called_at' => now()]);

        $this->travel(31)->minutes();

        $this->abrir()->assertCreated();

        $mesa = $this->mesa->fresh();
        $this->assertTrue($mesa->session_opened_at->gt($primeraApertura));
        $this->assertNull($mesa->call_type);
        $this->assertNull($mesa->called_at);
    }

    public function test_codigo_no_caduca_con_pedidos_activos(): void
    {
        $codigo = $this->abrir()->json('code');
        $this->pedidoActivo();

        $this->travel(2)->hours();

        $this->abrir()->assertStatus(409);
        $this->assertSame($codigo, $this->mesa->fresh()->session_code);
    }

    public function test_abrir_mesa_con_pedidos_del_panel_genera_codigo(): void
    {
        $this->pedidoActivo();

        $this->abrir()->assertCreated();
        $this->assertNotNull($this->mesa->fresh()->session_code);
    }

    public function test_con_el_ajuste_apagado_abrir_no_genera_codigo(): void
    {
        $this->apagarCodigo();

        $this->abrir()->assertOk()->assertExactJson(['code' => null]);
        $this->assertNull($this->mesa->fresh()->session_code);
    }

    public function test_menu_publico_informa_si_pide_codigo(): void
    {
        $this->getJson('/api/menu/el-rincon')->assertOk()->assertJsonPath('table_code_required', true);

        $this->apagarCodigo();

        $this->getJson('/api/menu/el-rincon')->assertOk()->assertJsonPath('table_code_required', false);
    }

    public function test_abrir_no_sirve_con_la_mesa_de_otro_restaurante(): void
    {
        Restaurant::create([
            'plan_id' => $this->restaurant->plan_id, 'name' => 'Otro', 'slug' => 'otro',
            'timezone' => 'America/Bogota', 'is_active' => true,
        ]);

        $this->postJson("/api/menu/otro/mesa/{$this->mesa->qr_code}/abrir")->assertNotFound();
        $this->assertNull($this->mesa->fresh()->session_code);
    }

    /** La carta consulta la mesa en bucle; eso no puede gastarle el cupo a abrir. */
    public function test_abrir_no_comparte_cupo_con_la_consulta_del_menu(): void
    {
        for ($i = 0; $i < 12; $i++) {
            $this->getJson('/api/menu/el-rincon')->assertOk();
        }

        $this->abrir()->assertCreated();
    }

    private function abrir(): TestResponse
    {
        return $this->postJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}/abrir");
    }

    private function apagarCodigo(): void
    {
        RestaurantSetting::create([
            'restaurant_id' => $this->restaurant->id, 'key_name' => 'qr_table_code', 'value' => '0',
        ]);
    }

    private function pedidoActivo(): Order
    {
        return Order::create([
            'restaurant_id' => $this->restaurant->id, 'table_id' => $this->mesa->id,
            'type' => 'dine_in', 'status' => 'pending', 'total' => 25000,
        ]);
    }
}
