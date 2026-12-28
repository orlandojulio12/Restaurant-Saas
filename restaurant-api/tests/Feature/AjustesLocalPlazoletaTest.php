<?php

namespace Tests\Feature;

use App\Models\FoodCourt;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Un local del lote comparte mesa y cuenta con los demás: la moneda y el corte
 * del día no son suyos para cambiarlos.
 */
class AjustesLocalPlazoletaTest extends TestCase
{
    use RefreshDatabase;

    private const MENSAJE = 'La moneda y el horario los pone la plazoleta.';

    public function test_un_local_del_lote_no_cambia_moneda_ni_zona(): void
    {
        $local = $this->entrarComo($this->plazoleta());

        $this->putJson('/api/settings', ['currency' => 'USD', 'timezone' => 'America/New_York', 'name' => 'Otro'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['currency' => self::MENSAJE, 'timezone' => self::MENSAJE]);
        $this->putJson('/api/settings', ['currency' => null])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['currency' => self::MENSAJE])
            ->assertJsonMissingValidationErrors('timezone');

        $fresco = $local->fresh();
        $this->assertSame('COP', $fresco->currency);
        $this->assertSame('America/Bogota', $fresco->timezone);
        $this->assertSame('El Carbonazo', $fresco->name);
    }

    public function test_un_local_del_lote_edita_lo_demas(): void
    {
        $this->entrarComo($this->plazoleta());

        $this->putJson('/api/settings', ['name' => 'Nuevo nombre'])
            ->assertOk()->assertJsonPath('restaurant.name', 'Nuevo nombre');
    }

    public function test_un_restaurante_suelto_sigue_eligiendo_moneda_y_zona(): void
    {
        $this->entrarComo(null);

        $this->putJson('/api/settings', ['currency' => 'USD', 'timezone' => 'America/New_York'])
            ->assertOk()
            ->assertJsonPath('restaurant.currency', 'USD')
            ->assertJsonPath('restaurant.timezone', 'America/New_York');
    }

    private function plazoleta(): FoodCourt
    {
        return FoodCourt::create(['name' => 'El Lote', 'slug' => 'el-lote', 'join_code' => 'LOTE-4821']);
    }

    private function entrarComo(?FoodCourt $plazoleta): Restaurant
    {
        $plan  = Plan::create(['name' => 'free', 'display_name' => 'Gratis']);
        $local = Restaurant::create([
            'plan_id' => $plan->id, 'food_court_id' => $plazoleta?->id, 'name' => 'El Carbonazo',
            'slug' => 'el-carbonazo', 'currency' => 'COP', 'timezone' => 'America/Bogota',
        ]);

        Sanctum::actingAs(User::create([
            'restaurant_id' => $local->id, 'name' => 'Ana', 'email' => 'ana@test.com',
            'password' => 'password', 'role' => 'admin', 'is_active' => true,
        ]));

        return $local;
    }
}
