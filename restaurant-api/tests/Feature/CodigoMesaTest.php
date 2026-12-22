<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Plan;
use App\Models\Product;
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

    public function test_ver_la_cuenta_sin_codigo_da_403(): void
    {
        $this->abrir()->assertCreated();

        $this->ver()->assertForbidden()->assertJsonPath('error', 'codigo_mesa');
    }

    public function test_ver_la_cuenta_con_codigo_malo_da_403(): void
    {
        $codigo = $this->abrir()->json('code');

        $this->ver($this->otroCodigo($codigo))->assertForbidden()->assertJsonPath('error', 'codigo_mesa');
    }

    public function test_ver_la_cuenta_con_codigo_bueno_da_200(): void
    {
        $codigo = $this->abrir()->json('code');

        $this->ver($codigo)->assertOk()->assertJsonPath('call_type', null);
    }

    public function test_la_cuenta_dice_si_hay_un_aviso_pendiente(): void
    {
        $codigo = $this->abrir()->json('code');
        $this->mesa->update(['call_type' => 'bill', 'called_at' => now()]);

        $this->ver($codigo)->assertOk()->assertJsonPath('call_type', 'bill');
    }

    /** Un `?code[]=` no puede tumbar la consulta con un 500. */
    public function test_un_codigo_que_no_es_texto_da_403(): void
    {
        $this->abrir()->assertCreated();

        $this->getJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}?code[]=1234")->assertForbidden();
    }

    public function test_pedir_sin_codigo_da_403_y_no_crea_pedido(): void
    {
        $this->abrir()->assertCreated();

        $this->pedir()->assertForbidden()->assertJsonPath('error', 'codigo_mesa');

        $this->assertDatabaseCount('orders', 0);
    }

    /** Con la mesa sin abrir no hay código que valga: el front la abre primero. */
    public function test_pedir_con_la_mesa_sin_abrir_da_403(): void
    {
        $this->pedir('0000')->assertForbidden()->assertJsonPath('error', 'codigo_mesa');

        $this->assertDatabaseCount('orders', 0);
    }

    /**
     * El id es secuencial y el slug público: si la ruta lo admitiera, cualquiera
     * sin el QR podría fallar el código cinco veces y bloquear una mesa ajena.
     */
    public function test_pedir_solo_con_table_id_da_422_y_no_gasta_intentos(): void
    {
        $codigo = $this->abrir()->json('code');

        for ($i = 0; $i < 6; $i++) {
            $this->pedir($this->otroCodigo($codigo), ['qr_code' => null, 'table_id' => $this->mesa->id])
                ->assertStatus(422)
                ->assertJsonValidationErrors(['qr_code']);
        }

        $this->ver($codigo)->assertOk();
        $this->assertDatabaseCount('orders', 0);
    }

    /** Todos los móviles del local salen por la misma IP. */
    public function test_consultar_la_mesa_en_bucle_no_gasta_el_cupo_de_pedir(): void
    {
        $codigo = $this->abrir()->json('code');

        for ($i = 0; $i < 11; $i++) {
            $this->ver($codigo)->assertOk();
        }

        $this->pedir($codigo)->assertCreated();
    }

    public function test_consultar_el_menu_no_gasta_el_cupo_del_login(): void
    {
        for ($i = 0; $i < 6; $i++) {
            $this->getJson('/api/menu/el-rincon')->assertOk();
        }

        // 422 por ir vacío: llegó al controlador, no lo paró el límite.
        $this->postJson('/api/auth/login')->assertStatus(422);
    }

    public function test_pedir_con_codigo_bueno_crea_el_pedido(): void
    {
        $codigo = $this->abrir()->json('code');

        $this->pedir($codigo)->assertCreated();

        $this->assertDatabaseCount('orders', 1);
    }

    public function test_codigo_de_otra_mesa_no_sirve(): void
    {
        $otra = RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '6', 'capacity' => 4,
            'qr_code' => Str::uuid()->toString(), 'status' => 'available',
        ]);

        $this->mesa->update(['session_code' => '1111', 'session_opened_at' => now()]);
        $otra->update(['session_code' => '2222', 'session_opened_at' => now()]);

        $this->ver('2222')->assertForbidden();
        $this->pedir('2222')->assertForbidden();
        $this->assertDatabaseCount('orders', 0);
    }

    public function test_cinco_fallos_bloquean_la_mesa(): void
    {
        $codigo = $this->abrir()->json('code');

        $this->fallar($codigo, 5);

        $respuesta = $this->ver($codigo)->assertStatus(429)->assertJsonPath('error', 'codigo_bloqueado');
        $this->assertGreaterThan(0, $respuesta->json('retry_after'));

        $this->pedir($codigo)->assertStatus(429);
        $this->assertDatabaseCount('orders', 0);
    }

    /** El bloqueo cuenta desde el quinto fallo, no desde el primero. */
    public function test_el_bloqueo_dura_cinco_minutos_desde_el_quinto_fallo(): void
    {
        $this->freezeTime();
        $codigo = $this->abrir()->json('code');

        $this->fallar($codigo, 4);
        $this->travel(4)->minutes();
        $this->fallar($codigo, 1);
        $this->travel(2)->minutes();

        $this->ver($codigo)->assertStatus(429)->assertJsonPath('retry_after', 180);

        $this->travel(4)->minutes();

        $this->ver($codigo)->assertOk();
    }

    /**
     * La carta consulta en bucle con el código bueno: si acertar limpiara el
     * contador, quien prueba desde fuera recuperaría sus intentos en cada vuelta.
     */
    public function test_un_acierto_no_reinicia_los_fallos(): void
    {
        $codigo = $this->abrir()->json('code');

        $this->fallar($codigo, 4);
        $this->ver($codigo)->assertOk();
        $this->fallar($codigo, 1);

        $this->ver($codigo)->assertStatus(429)->assertJsonPath('error', 'codigo_bloqueado');
    }

    /** La carta consulta en bucle antes de que nadie escriba nada. */
    public function test_consultar_sin_codigo_no_gasta_intentos(): void
    {
        $codigo = $this->abrir()->json('code');

        for ($i = 0; $i < 8; $i++) {
            $this->ver()->assertForbidden();
        }

        $this->ver($codigo)->assertOk();
    }

    public function test_con_el_ajuste_apagado_no_se_pide_codigo(): void
    {
        $this->apagarCodigo();

        $this->pedir()->assertCreated();
        $this->ver()->assertOk();
    }

    private function ver(?string $codigo = null): TestResponse
    {
        $consulta = $codigo === null ? '' : "?code={$codigo}";

        return $this->getJson("/api/menu/el-rincon/mesa/{$this->mesa->qr_code}{$consulta}");
    }

    private function pedir(?string $codigo = null, array $extra = []): TestResponse
    {
        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos']);
        $producto  = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Bandeja', 'price' => 25000,
        ]);

        return $this->postJson('/api/orders/qr', array_merge([
            'restaurant_slug' => 'el-rincon',
            'qr_code'         => $this->mesa->qr_code,
            'code'            => $codigo,
            'items'           => [['product_id' => $producto->id, 'quantity' => 1]],
        ], $extra));
    }

    private function otroCodigo(string $codigo): string
    {
        return $codigo === '0000' ? '0001' : '0000';
    }

    private function fallar(string $codigo, int $veces): void
    {
        for ($i = 0; $i < $veces; $i++) {
            $this->ver($this->otroCodigo($codigo))->assertForbidden();
        }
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
