<?php

namespace Tests\Feature;

use App\Events\TableStatusUpdated;
use App\Models\FoodCourt;
use App\Models\FoodCourtAdmin;
use App\Models\Order;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Cada sesión entra solo por su puerta.
 *
 * Una mesa de plazoleta tiene restaurant_id nulo, y un token que no es de un
 * restaurante también lo daría: null === null no puede abrir nada.
 */
class PlazoletaAislamientoTest extends TestCase
{
    use RefreshDatabase;

    private FoodCourtAdmin $adminDeLote;
    private RestaurantTable $mesaDePlazoleta;
    private User $meseroDeLocalA;
    private User $adminDeLocalA;
    private User $meseroDeOtraPlazoleta;
    private User $meseroSuelto;
    private User $adminSuelto;

    protected function setUp(): void
    {
        parent::setUp();

        Event::fake([TableStatusUpdated::class]);

        $lote     = $this->plazoleta('El Lote');
        $otroLote = $this->plazoleta('La Otra');

        $localA  = $this->restaurante($lote);
        $localB  = $this->restaurante($otroLote);
        $suelto  = $this->restaurante(null);

        $this->adminDeLote = FoodCourtAdmin::create([
            'food_court_id' => $lote->id, 'name' => 'Marta',
            'email' => 'marta@lote.com', 'password' => 'secreta123', 'is_active' => true,
        ]);

        $this->mesaDePlazoleta = RestaurantTable::create([
            'food_court_id' => $lote->id, 'number' => '5', 'qr_code' => (string) Str::uuid(),
        ]);

        $this->meseroDeLocalA        = $this->usuario($localA, 'waiter');
        $this->adminDeLocalA         = $this->usuario($localA, 'admin');
        $this->meseroDeOtraPlazoleta = $this->usuario($localB, 'waiter');
        $this->meseroSuelto          = $this->usuario($suelto, 'waiter');
        $this->adminSuelto           = $this->usuario($suelto, 'admin');
    }

    public function test_el_token_del_administrador_no_entra_al_panel_de_restaurantes(): void
    {
        // Token de verdad y no actingAs: es auth:sanctum quien acepta el token
        // de cualquier modelo, y eso es lo que hay que ver frenado.
        $this->withToken($this->adminDeLote->createToken('panel')->plainTextToken);

        $mesa = "/api/tables/{$this->mesaDePlazoleta->id}";

        $this->getJson($mesa)
            ->assertForbidden()
            ->assertJsonPath('message', 'Esta sesión no es de un restaurante.');
        $this->getJson("{$mesa}/orders")->assertForbidden();
        $this->postJson("{$mesa}/atender")->assertForbidden();
        $this->deleteJson($mesa)->assertForbidden();
        $this->getJson('/api/orders')->assertForbidden();
        $this->getJson('/api/auth/me')->assertForbidden();
    }

    public function test_un_mesero_de_la_plazoleta_ve_una_mesa_de_la_plazoleta(): void
    {
        Sanctum::actingAs($this->meseroDeLocalA);
        $mesa = "/api/tables/{$this->mesaDePlazoleta->id}";

        $this->getJson($mesa)->assertOk();
        $this->getJson("{$mesa}/orders")->assertOk();
        $this->postJson("{$mesa}/atender")->assertOk();
        $this->postJson("{$mesa}/reiniciar-codigo")->assertOk();
    }

    public function test_un_mesero_de_otra_plazoleta_no_ve_la_mesa(): void
    {
        Sanctum::actingAs($this->meseroDeOtraPlazoleta);
        $this->assertMesaCerrada();
    }

    public function test_un_mesero_de_restaurante_suelto_no_ve_la_mesa(): void
    {
        Sanctum::actingAs($this->meseroSuelto);
        $this->assertMesaCerrada();
    }

    public function test_un_local_no_edita_ni_borra_mesas_de_la_plazoleta(): void
    {
        Sanctum::actingAs($this->adminDeLocalA);
        $this->putJson("/api/tables/{$this->mesaDePlazoleta->id}", ['capacity' => 8])->assertForbidden();
        $this->deleteJson("/api/tables/{$this->mesaDePlazoleta->id}")->assertForbidden();
        $this->assertModelExists($this->mesaDePlazoleta);
    }

    public function test_un_local_de_plazoleta_no_crea_mesas_propias(): void
    {
        Sanctum::actingAs($this->adminDeLocalA);
        $this->postJson('/api/tables', ['number' => '1'])
            ->assertStatus(422)
            ->assertJsonPath('message', 'Las mesas de este local son de la plazoleta.');
    }

    public function test_un_restaurante_suelto_sigue_creando_mesas(): void
    {
        Sanctum::actingAs($this->adminSuelto);
        $this->postJson('/api/tables', ['number' => '1'])->assertCreated();
    }

    public function test_el_grupo_de_la_plazoleta_solo_admite_a_su_administrador_activo(): void
    {
        // Todavía ninguna ruta usa el middleware: se prueba con una de mentira.
        Route::middleware(['auth:sanctum', 'food_court.scope'])
            ->get('/api/_prueba-plazoleta', fn (Request $request) => [
                'food_court_id' => $request->input('food_court_id'),
            ]);

        Sanctum::actingAs($this->adminDeLote);
        // El id lo pone el token: el que venga en la petición se pisa.
        $this->getJson('/api/_prueba-plazoleta?food_court_id=999')
            ->assertOk()
            ->assertJsonPath('food_court_id', $this->adminDeLote->food_court_id);

        Sanctum::actingAs($this->adminDeLocalA);
        $this->getJson('/api/_prueba-plazoleta')->assertForbidden();

        $this->adminDeLote->update(['is_active' => false]);
        Sanctum::actingAs($this->adminDeLote);
        $this->getJson('/api/_prueba-plazoleta')->assertForbidden();
    }

    public function test_la_cocina_de_un_local_no_opera_mesas_de_la_plazoleta(): void
    {
        // Verlas le enseñaría los pedidos de los otros locales.
        Sanctum::actingAs($this->usuario($this->adminDeLocalA->restaurant, 'kitchen'));
        $this->assertMesaCerrada();
    }

    public function test_la_cocina_de_un_restaurante_suelto_sigue_viendo_sus_mesas(): void
    {
        $restaurant = $this->adminSuelto->restaurant;
        $mesa = RestaurantTable::create([
            'restaurant_id' => $restaurant->id, 'number' => '1', 'qr_code' => (string) Str::uuid(),
        ]);

        Sanctum::actingAs($this->usuario($restaurant, 'kitchen'));
        $this->getJson("/api/tables/{$mesa->id}")->assertOk();
    }

    public function test_el_administrador_del_lote_no_escucha_canales_de_restaurantes(): void
    {
        // En pruebas el broadcaster es el nulo, que autoriza sin preguntar: se
        // cambia por uno que firma de verdad y se le registran los canales.
        config([
            'broadcasting.default'                   => 'reverb',
            'broadcasting.connections.reverb.key'    => 'clave',
            'broadcasting.connections.reverb.secret' => 'secreto',
            'broadcasting.connections.reverb.app_id' => '1',
        ]);
        require base_path('routes/channels.php');

        $escuchar = fn (string $canal) => $this->postJson('/api/broadcasting/auth', [
            'socket_id' => '1.1', 'channel_name' => "private-{$canal}",
        ]);

        // Sin restaurant_id, (int) null es 0: coincidiría con "0" o con
        // cualquier texto que no sea un número.
        Sanctum::actingAs($this->adminDeLote);
        $escuchar('restaurant.0.tables')->assertForbidden();
        $escuchar('restaurant.x.tables')->assertForbidden();
        $escuchar('restaurant..tables')->assertForbidden();

        Sanctum::actingAs($this->meseroSuelto);
        $escuchar("restaurant.{$this->meseroSuelto->restaurant_id}.tables")->assertOk();
    }

    private function assertMesaCerrada(): void
    {
        $mesa = "/api/tables/{$this->mesaDePlazoleta->id}";

        $this->getJson($mesa)->assertForbidden();
        $this->getJson("{$mesa}/orders")->assertForbidden();
        $this->postJson("{$mesa}/atender")->assertForbidden();
        $this->postJson("{$mesa}/reiniciar-codigo")->assertForbidden();
    }

    private function plazoleta(string $nombre): FoodCourt
    {
        return FoodCourt::create([
            'name' => $nombre, 'slug' => Str::slug($nombre), 'join_code' => FoodCourt::nuevoCodigo(),
        ]);
    }

    public function test_la_sala_de_un_local_es_la_de_la_plazoleta_con_solo_sus_pedidos(): void
    {
        $localA = $this->meseroDeLocalA->restaurant;
        $vecino = $this->restaurante($localA->foodCourt);

        $this->pedidoEnMesa($localA, 30000);
        $this->pedidoEnMesa($vecino, 99000);

        Sanctum::actingAs($this->meseroDeLocalA);

        $this->getJson('/api/tables')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.number', '5')
            ->assertJsonPath('0.shared', true)
            // Lo del vecino no sale: ni en el total ni en el conteo.
            ->assertJsonPath('0.active_orders_count', 1)
            ->assertJsonPath('0.active_total', '30000.00');
    }

    public function test_la_sala_compartida_no_se_ve_desde_otra_plazoleta_ni_un_local_suelto(): void
    {
        Sanctum::actingAs($this->meseroDeOtraPlazoleta);
        $this->getJson('/api/tables')->assertOk()->assertJsonCount(0);

        Sanctum::actingAs($this->meseroSuelto);
        $this->getJson('/api/tables')->assertOk()->assertJsonCount(0);
    }

    private function pedidoEnMesa(Restaurant $local, float $total): Order
    {
        return Order::create([
            'restaurant_id' => $local->id, 'table_id' => $this->mesaDePlazoleta->id,
            'type' => 'dine_in', 'status' => 'pending', 'subtotal' => $total, 'total' => $total,
        ]);
    }

    private function restaurante(?FoodCourt $plazoleta): Restaurant
    {
        $plan = Plan::firstOrCreate(
            ['name' => 'pro'],
            ['display_name' => 'Pro', 'max_tables' => 0, 'max_daily_orders' => 0],
        );

        return Restaurant::create([
            'plan_id' => $plan->id, 'food_court_id' => $plazoleta?->id,
            'name' => 'Local', 'slug' => 'local-' . Str::random(8), 'is_active' => true,
        ]);
    }

    private function usuario(Restaurant $restaurant, string $role): User
    {
        return User::create([
            'restaurant_id' => $restaurant->id, 'name' => $role,
            'email' => Str::random(10) . '@test.com', 'password' => 'password', 'role' => $role,
        ]);
    }
}
