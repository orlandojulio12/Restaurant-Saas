<?php

namespace Tests\Feature;

use App\Models\FoodCourt;
use App\Models\FoodCourtAdmin;
use App\Models\Order;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * El panel del administrador del lote: ajustes, código, locales y mesas.
 *
 * Nada de lo que responde puede llevar dinero ni pedidos de los locales.
 */
class PanelPlazoletaTest extends TestCase
{
    use RefreshDatabase;

    private FoodCourt $plazoleta;
    private FoodCourtAdmin $admin;
    private Restaurant $localA;

    protected function setUp(): void
    {
        parent::setUp();

        Plan::create([
            'name' => 'free', 'display_name' => 'Gratis',
            'max_tables' => 2, 'max_products' => 20, 'max_daily_orders' => 20,
        ]);

        $this->plazoleta = $this->plazoleta('El Lote', 'LOTE-4821');
        $this->admin     = FoodCourtAdmin::create([
            'food_court_id' => $this->plazoleta->id, 'name' => 'Marta',
            'email' => 'admin@ellote.co', 'password' => 'secreta123', 'is_active' => true,
        ]);
        $this->localA = $this->local('El Carbonazo', $this->plazoleta);
    }

    public function test_ve_los_datos_y_ajustes_de_su_plazoleta(): void
    {
        $r = $this->comoAdmin()->getJson('/api/plazoleta')->assertOk();

        $this->assertEqualsCanonicalizing(
            ['id', 'name', 'slug', 'join_code', 'currency', 'timezone', 'logo_url', 'brand_color',
                'cover_url', 'address', 'city', 'country', 'table_code_required', 'waiter_confirm',
                'staff_cross_orders'],
            array_keys($r->json())
        );
        $r->assertJsonPath('name', 'El Lote')->assertJsonPath('table_code_required', true);
    }

    public function test_actualiza_los_ajustes_de_la_plazoleta(): void
    {
        $this->comoAdmin()->putJson('/api/plazoleta', ['staff_cross_orders' => false, 'brand_color' => '#AA3300'])
            ->assertOk()->assertJsonPath('staff_cross_orders', false);

        $this->assertSame('#AA3300', $this->plazoleta->fresh()->brand_color);
    }

    public function test_moneda_zona_codigo_y_slug_no_se_editan(): void
    {
        $this->comoAdmin()->putJson('/api/plazoleta', [
            'currency' => 'USD', 'timezone' => 'America/New_York', 'join_code' => 'MIO-1', 'slug' => 'otro',
        ])->assertOk();

        $fresca = $this->plazoleta->fresh();
        $this->assertSame('COP', $fresca->currency);
        $this->assertSame('America/Bogota', $fresca->timezone);
        $this->assertSame('LOTE-4821', $fresca->join_code);
        $this->assertSame('el-lote', $fresca->slug);
    }

    public function test_ajustes_invalidos_dan_422(): void
    {
        $this->comoAdmin()->putJson('/api/plazoleta', [
            'brand_color' => 'rojo', 'name' => '', 'waiter_confirm' => null, 'country' => null,
        ])->assertStatus(422)->assertJsonValidationErrors(['brand_color', 'name', 'waiter_confirm', 'country']);
    }

    public function test_sube_logo_y_portada_y_borra_los_anteriores(): void
    {
        Storage::fake('public');

        $subir = fn() => $this->comoAdmin()->post('/api/plazoleta', [
            '_method' => 'PUT',
            'logo'    => UploadedFile::fake()->image('logo.png'),
            'cover'   => UploadedFile::fake()->image('portada.png'),
        ], ['Accept' => 'application/json'])->assertOk();

        $subir();
        $subir();

        $archivos = Storage::disk('public')->allFiles("food-courts/{$this->plazoleta->id}");
        $this->assertCount(2, $archivos);
        $this->assertStringContainsString('food-courts/', $this->plazoleta->fresh()->logo_url);
        $this->assertStringContainsString('food-courts/', $this->plazoleta->fresh()->cover_url);
    }

    public function test_las_imagenes_no_se_cambian_escribiendo_una_url(): void
    {
        $this->plazoleta->update(['logo_url' => '/storage/food-courts/1/mio.jpg']);

        $this->comoAdmin()->putJson('/api/plazoleta', [
            'logo_url' => '/storage/logos/7/ajeno.jpg', 'cover_url' => '/storage/covers/7/ajena.jpg',
        ])->assertOk();

        $this->assertSame('/storage/food-courts/1/mio.jpg', $this->plazoleta->fresh()->logo_url);
        $this->assertNull($this->plazoleta->fresh()->cover_url);
    }

    public function test_subir_o_quitar_no_borra_archivos_ajenos(): void
    {
        Storage::fake('public');
        Storage::disk('public')->put('logos/7/ajeno.jpg', 'x');
        Storage::disk('public')->put('covers/7/ajena.jpg', 'x');
        // Un valor ajeno que ya estuviera guardado.
        $this->plazoleta->update([
            'logo_url'  => '/storage/logos/7/ajeno.jpg',
            'cover_url' => "/storage/food-courts/{$this->plazoleta->id}/../../covers/7/ajena.jpg",
        ]);

        $this->comoAdmin()->post('/api/plazoleta', [
            '_method' => 'PUT', 'logo' => UploadedFile::fake()->image('logo.png'), 'remove_cover' => '1',
        ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('cover_url', null);

        Storage::disk('public')->assertExists(['logos/7/ajeno.jpg', 'covers/7/ajena.jpg']);
    }

    public function test_quitar_una_imagen_borra_su_archivo(): void
    {
        Storage::fake('public');
        $this->comoAdmin()->post('/api/plazoleta', [
            '_method' => 'PUT',
            'logo'    => UploadedFile::fake()->image('logo.png'),
            'cover'   => UploadedFile::fake()->image('portada.png'),
        ], ['Accept' => 'application/json'])->assertOk();

        $this->comoAdmin()->putJson('/api/plazoleta', ['remove_logo' => true, 'remove_cover' => false])
            ->assertOk()->assertJsonPath('logo_url', null);

        $this->assertNotNull($this->plazoleta->fresh()->cover_url);
        $this->assertCount(1, Storage::disk('public')->allFiles("food-courts/{$this->plazoleta->id}"));
    }

    public function test_regenerar_el_codigo_invalida_el_viejo_y_no_saca_a_nadie(): void
    {
        $viejo = $this->plazoleta->join_code;
        $nuevo = $this->comoAdmin()->postJson('/api/plazoleta/codigo')->assertOk()->json('join_code');

        $this->assertNotSame($viejo, $nuevo);
        $this->registrarLocal($viejo)->assertStatus(422);
        $this->registrarLocal($nuevo)->assertCreated();
        $this->assertSame($this->plazoleta->id, $this->localA->fresh()->food_court_id);
    }

    public function test_la_lista_de_locales_no_trae_dinero(): void
    {
        $this->local('Ajeno', $this->plazoleta('Otra', 'OTRA-0001'));
        $this->local('Suelto', null);

        $r = $this->comoAdmin()->getJson('/api/plazoleta/locales')->assertOk()->assertJsonCount(1);

        $this->assertEqualsCanonicalizing(
            ['id', 'name', 'slug', 'logo_url', 'brand_color', 'is_active', 'created_at'],
            array_keys($r->json('0'))
        );
    }

    public function test_sacar_un_local_con_pedidos_abiertos_da_409(): void
    {
        $this->pedido($this->localA, $this->mesa($this->plazoleta, '1'), 'pending');

        $this->comoAdmin()->deleteJson("/api/plazoleta/locales/{$this->localA->id}")
            ->assertStatus(409)
            ->assertJsonPath('message', 'Ese local tiene pedidos abiertos en mesas de la plazoleta.');
        $this->assertSame($this->plazoleta->id, $this->localA->fresh()->food_court_id);
    }

    public function test_sacar_un_local_sin_pedidos_lo_deja_suelto(): void
    {
        // Un pedido ya cobrado y uno abierto para llevar no lo retienen.
        $this->pedido($this->localA, $this->mesa($this->plazoleta, '1'), 'closed');
        $this->pedido($this->localA, null, 'pending');

        $this->comoAdmin()->deleteJson("/api/plazoleta/locales/{$this->localA->id}")->assertNoContent();
        $this->assertNull($this->localA->fresh()->food_court_id);
    }

    public function test_no_saca_locales_de_otra_plazoleta(): void
    {
        $otra  = $this->plazoleta('Otra', 'OTRA-0001');
        $ajeno = $this->local('Ajeno', $otra);

        $this->comoAdmin()->deleteJson("/api/plazoleta/locales/{$ajeno->id}")->assertNotFound();
        $this->comoAdmin()->deleteJson('/api/plazoleta/locales/999')->assertNotFound();
        $this->assertSame($otra->id, $ajeno->fresh()->food_court_id);
    }

    public function test_crea_mesa_con_qr_y_numero_unico_por_plazoleta(): void
    {
        // El mismo número en otra plazoleta no estorba.
        $this->mesa($this->plazoleta('Otra', 'OTRA-0001'), '5');

        $r = $this->comoAdmin()->postJson('/api/plazoleta/mesas', ['number' => '5'])
            ->assertCreated()
            ->assertJsonPath('capacity', 4)
            ->assertJsonPath('status', 'available');
        $this->assertEqualsCanonicalizing(['id', 'number', 'capacity', 'status', 'qr_code'], array_keys($r->json()));
        $this->assertNotEmpty($r->json('qr_code'));

        $this->comoAdmin()->postJson('/api/plazoleta/mesas', ['number' => '5'])
            ->assertStatus(422)->assertJsonValidationErrors('number');
    }

    public function test_el_plan_gratis_no_limita_las_mesas_del_lote(): void
    {
        foreach (range(1, 3) as $n) {
            $this->comoAdmin()->postJson('/api/plazoleta/mesas', ['number' => (string) $n])->assertCreated();
        }
    }

    public function test_lista_y_edita_solo_sus_mesas(): void
    {
        $mesa = $this->mesa($this->plazoleta, '1');
        $this->mesa($this->plazoleta('Otra', 'OTRA-0001'), '9');

        $this->comoAdmin()->getJson('/api/plazoleta/mesas')->assertOk()->assertJsonCount(1)
            ->assertJsonPath('0.number', '1');

        $this->comoAdmin()->putJson("/api/plazoleta/mesas/{$mesa->id}", [
            'number' => '1', 'capacity' => 6, 'status' => 'reserved',
        ])->assertOk()->assertJsonPath('capacity', 6)->assertJsonPath('status', 'reserved')
            ->assertJsonPath('qr_code', $mesa->qr_code);
    }

    public function test_no_toca_mesas_de_otra_plazoleta(): void
    {
        $ajena = $this->mesa($this->plazoleta('Otra', 'OTRA-0001'), '9');

        $this->comoAdmin()->putJson("/api/plazoleta/mesas/{$ajena->id}", ['number' => '2'])->assertNotFound();
        $this->comoAdmin()->deleteJson("/api/plazoleta/mesas/{$ajena->id}")->assertNotFound();
        $this->assertSame('9', $ajena->fresh()->number);
    }

    public function test_no_borra_una_mesa_con_pedidos_abiertos(): void
    {
        $mesa = $this->mesa($this->plazoleta, '1');
        $this->pedido($this->localA, $mesa, 'proposed');

        $this->comoAdmin()->deleteJson("/api/plazoleta/mesas/{$mesa->id}")->assertStatus(409);
        $this->assertNotNull($mesa->fresh());
    }

    public function test_borra_una_mesa_sin_pedidos_abiertos(): void
    {
        $mesa = $this->mesa($this->plazoleta, '1');
        $this->pedido($this->localA, $mesa, 'closed');

        $this->comoAdmin()->deleteJson("/api/plazoleta/mesas/{$mesa->id}")->assertNoContent();
        $this->assertNull($mesa->fresh());
    }

    public function test_el_personal_de_un_local_no_entra_al_panel_del_lote(): void
    {
        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->localA->id, 'name' => 'Ana',
            'email' => 'ana@test.com', 'password' => 'password', 'role' => 'admin',
        ]));

        $this->getJson('/api/plazoleta')->assertForbidden();
        $this->getJson('/api/plazoleta/locales')->assertForbidden();
        $this->postJson('/api/plazoleta/codigo')->assertForbidden();
        $this->deleteJson("/api/plazoleta/locales/{$this->localA->id}")->assertForbidden();
    }

    private function comoAdmin(): static
    {
        Sanctum::actingAs($this->admin);

        return $this;
    }

    private function plazoleta(string $nombre, string $codigo): FoodCourt
    {
        return FoodCourt::create(['name' => $nombre, 'slug' => \Illuminate\Support\Str::slug($nombre), 'join_code' => $codigo])
            ->refresh();
    }

    private function local(string $nombre, ?FoodCourt $plazoleta): Restaurant
    {
        return Restaurant::create([
            'plan_id' => Plan::first()->id, 'food_court_id' => $plazoleta?->id,
            'name' => $nombre, 'slug' => \Illuminate\Support\Str::slug($nombre),
        ]);
    }

    private function mesa(FoodCourt $plazoleta, string $numero): RestaurantTable
    {
        return RestaurantTable::create([
            'food_court_id' => $plazoleta->id, 'number' => $numero,
            'qr_code' => (string) \Illuminate\Support\Str::uuid(),
        ]);
    }

    private function pedido(Restaurant $local, ?RestaurantTable $mesa, string $estado): Order
    {
        return Order::create([
            'restaurant_id' => $local->id, 'table_id' => $mesa?->id, 'type' => $mesa ? 'dine_in' : 'takeaway',
            'status' => $estado, 'subtotal' => 1000, 'total' => 1000,
        ]);
    }

    private function registrarLocal(string $codigo): TestResponse
    {
        // Como visitante: el alta es pública.
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/auth/register', [
            'restaurant_name' => 'Nuevo', 'admin_name' => 'Luis', 'email' => 'luis@nuevo.co',
            'password' => 'secreto123', 'password_confirmation' => 'secreto123',
            'food_court_code' => $codigo,
        ]);
    }
}
