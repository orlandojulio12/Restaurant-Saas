<?php

namespace Tests\Feature;

use App\Models\FoodCourt;
use App\Models\FoodCourtAdmin;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * El alta y la sesión de quien administra la plazoleta.
 *
 * Es una cuenta aparte de la de los locales: su token abre /api/plazoleta y
 * nada del panel de un restaurante, y al revés.
 */
class PlazoletaAuthTest extends TestCase
{
    use RefreshDatabase;

    public function test_registra_plazoleta_y_administrador_y_devuelve_token(): void
    {
        $r = $this->alta()->assertCreated();

        $this->assertNotEmpty($r->json('token'));
        $this->assertSame('El Lote', $r->json('food_court.name'));
        $this->assertSame('el-lote', $r->json('food_court.slug'));
        $this->assertSame('COP', $r->json('food_court.currency'));
        $this->assertSame('America/Bogota', $r->json('food_court.timezone'));
        $this->assertNull($r->json('food_court.logo_url'));
        $this->assertMatchesRegularExpression('/^[A-Z]{4}-\d{4}$/', $r->json('food_court.join_code'));
        $this->assertArrayNotHasKey('password', $r->json('admin'));
    }

    public function test_dos_plazoletas_con_el_mismo_nombre_no_chocan_de_slug(): void
    {
        $this->alta()->assertCreated();

        $this->alta(['email' => 'otra@ellote.co'])
            ->assertCreated()
            ->assertJsonPath('food_court.slug', 'el-lote-2');
    }

    public function test_el_token_sirve_para_me_y_no_para_el_panel(): void
    {
        $token = $this->alta()->json('token');

        $this->withToken($token)->getJson('/api/plazoleta/me')->assertOk()
            ->assertJsonPath('admin.email', 'admin@ellote.co')
            ->assertJsonPath('food_court.name', 'El Lote')
            ->assertJsonMissingPath('token');
        $this->withToken($token)->getJson('/api/auth/me')->assertForbidden();
    }

    public function test_un_token_de_restaurante_no_entra_a_la_plazoleta(): void
    {
        Sanctum::actingAs($this->usuarioDeRestaurante());

        $this->getJson('/api/plazoleta/me')->assertForbidden();
    }

    public function test_correo_repetido_da_422(): void
    {
        $this->alta()->assertCreated();

        $this->alta()->assertStatus(422)->assertJsonValidationErrors('email');

        // El rechazo no deja una plazoleta huérfana.
        $this->assertSame(1, FoodCourt::count());
    }

    public function test_el_login_devuelve_token_y_anota_la_entrada(): void
    {
        $this->alta()->assertCreated();
        FoodCourtAdmin::query()->update(['last_login_at' => null]);

        $r = $this->entrar()->assertOk()->assertJsonPath('food_court.name', 'El Lote');

        $this->assertNotEmpty($r->json('token'));
        $this->assertNotNull(FoodCourtAdmin::sole()->last_login_at);
    }

    public function test_login_con_contrasena_mala_da_401(): void
    {
        $this->alta()->assertCreated();

        $this->entrar(['password' => 'equivocada'])
            ->assertUnauthorized()
            ->assertJsonPath('message', 'Credenciales incorrectas.');
        $this->entrar(['email' => 'nadie@ellote.co'])->assertUnauthorized();
    }

    public function test_administrador_desactivado_no_entra(): void
    {
        $this->alta()->assertCreated();
        FoodCourtAdmin::query()->update(['is_active' => false]);

        $this->entrar()->assertForbidden();
    }

    public function test_salir_revoca_el_token(): void
    {
        $token = $this->alta()->json('token');

        $this->withToken($token)->postJson('/api/plazoleta/logout')->assertNoContent();

        // El guard recuerda al usuario entre peticiones de un mismo test.
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/plazoleta/me')->assertUnauthorized();
    }

    public function test_una_plazoleta_recien_creada_ya_trae_sus_ajustes_encendidos(): void
    {
        $plazoleta = FoodCourt::create([
            'name' => 'El Lote', 'slug' => 'el-lote', 'join_code' => FoodCourt::nuevoCodigo(),
        ]);

        // Sin refresh(): el valor por defecto de la base no llega al objeto.
        $this->assertTrue($plazoleta->table_code_required);
        $this->assertTrue($plazoleta->waiter_confirm);
        $this->assertTrue($plazoleta->staff_cross_orders);
        $this->assertTrue($plazoleta->is_active);
    }

    private function alta(array $datos = []): TestResponse
    {
        return $this->postJson('/api/auth/plazoleta/register', array_merge([
            'food_court_name'       => 'El Lote',
            'admin_name'            => 'Marta',
            'email'                 => 'admin@ellote.co',
            'password'              => 'secreta123',
            'password_confirmation' => 'secreta123',
        ], $datos));
    }

    private function entrar(array $datos = []): TestResponse
    {
        return $this->postJson('/api/auth/plazoleta/login', array_merge([
            'email' => 'admin@ellote.co', 'password' => 'secreta123',
        ], $datos));
    }

    private function usuarioDeRestaurante(): User
    {
        $plan = Plan::firstOrCreate(['name' => 'pro'], ['display_name' => 'Pro']);
        $restaurant = Restaurant::create(['plan_id' => $plan->id, 'name' => 'Local', 'slug' => 'local']);

        return User::create([
            'restaurant_id' => $restaurant->id, 'name' => 'Ana',
            'email' => 'ana@test.com', 'password' => 'password', 'role' => 'admin',
        ]);
    }
}
