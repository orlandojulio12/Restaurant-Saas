<?php

namespace Tests\Feature;

use App\Models\FoodCourt;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RegistroLocalPlazoletaTest extends TestCase
{
    use RefreshDatabase;

    private FoodCourt $plazoleta;

    protected function setUp(): void
    {
        parent::setUp();

        Plan::create([
            'name' => 'free', 'display_name' => 'Gratis',
            'max_tables' => 2, 'max_products' => 20, 'max_daily_orders' => 20,
        ]);

        $this->plazoleta = FoodCourt::create([
            'name' => 'El Lote', 'slug' => 'el-lote', 'join_code' => 'LOTE-4821',
            'country' => 'CO', 'currency' => 'COP', 'timezone' => 'America/Bogota',
        ]);
    }

    private function alta(array $extra = [])
    {
        return $this->postJson('/api/auth/register', array_merge([
            'restaurant_name'       => 'El Carbonazo',
            'admin_name'            => 'Ana Pérez',
            'email'                 => 'ana@carbonazo.com',
            'password'              => 'secreto123',
            'password_confirmation' => 'secreto123',
        ], $extra));
    }

    public function test_con_codigo_el_local_nace_dentro_de_la_plazoleta(): void
    {
        $r = $this->alta(['food_court_code' => 'LOTE-4821'])->assertCreated();

        $this->assertSame($this->plazoleta->id, Restaurant::find($r->json('restaurant.id'))->food_court_id);
        $this->assertSame(
            ['id' => $this->plazoleta->id, 'name' => 'El Lote', 'slug' => 'el-lote'],
            $r->json('restaurant.food_court')
        );
        $this->assertSame('tables', RestaurantSetting::where('key_name', 'mode')->value('value'));
    }

    public function test_el_codigo_no_distingue_mayusculas_ni_espacios(): void
    {
        $r = $this->alta(['food_court_code' => ' lote-4821 '])->assertCreated();

        $this->assertSame('El Lote', $r->json('restaurant.food_court.name'));
    }

    public function test_hereda_moneda_y_zona_de_la_plazoleta(): void
    {
        $r = $this->alta([
            'food_court_code' => 'LOTE-4821',
            'currency'        => 'USD',
            'timezone'        => 'America/New_York',
        ])->assertCreated();

        $this->assertSame('COP', $r->json('restaurant.currency'));
        $this->assertSame('America/Bogota', $r->json('restaurant.timezone'));
    }

    public function test_codigo_inexistente_da_422_y_no_crea_nada(): void
    {
        $this->alta(['food_court_code' => 'NADA-0000'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['food_court_code' => 'Ese código de plazoleta no existe.']);

        $this->assertSame(0, Restaurant::count());
        $this->assertSame(0, User::count());
    }

    /** "0" es un código escrito, no la ausencia de código. */
    public function test_el_codigo_cero_tambien_se_busca(): void
    {
        $this->alta(['food_court_code' => '0'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['food_court_code' => 'Ese código de plazoleta no existe.']);

        $this->assertSame(0, Restaurant::count());
    }

    public function test_codigo_de_plazoleta_inactiva_da_422(): void
    {
        $this->plazoleta->update(['is_active' => false]);

        $this->alta(['food_court_code' => 'LOTE-4821'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['food_court_code' => 'Ese código de plazoleta no existe.']);

        $this->assertSame(0, Restaurant::count());
    }

    public function test_sin_codigo_todo_sigue_igual(): void
    {
        $r = $this->alta(['currency' => 'USD'])->assertCreated();

        $this->assertNull($r->json('restaurant.food_court'));
        $this->assertArrayHasKey('food_court', $r->json('restaurant'));
        $this->assertSame('USD', $r->json('restaurant.currency'));
    }

    public function test_la_plazoleta_tambien_sale_en_login_y_me(): void
    {
        $this->alta(['food_court_code' => 'LOTE-4821'])->assertCreated();

        $token = $this->postJson('/api/auth/login', [
            'email' => 'ana@carbonazo.com', 'password' => 'secreto123',
        ])->assertOk()->assertJsonPath('restaurant.food_court.slug', 'el-lote')->json('token');

        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/auth/me')
            ->assertOk()
            ->assertJsonPath('restaurant.food_court.slug', 'el-lote');
    }

    /** Los locales de un mismo lote se dan de alta el mismo día y desde el mismo wifi. */
    public function test_caben_diez_altas_por_hora_desde_la_misma_ip(): void
    {
        foreach (range(1, 10) as $n) {
            $this->alta(['email' => "local{$n}@lote.com", 'food_court_code' => 'LOTE-4821'])->assertCreated();
        }

        $this->alta(['email' => 'local11@lote.com'])->assertStatus(429);
    }
}
