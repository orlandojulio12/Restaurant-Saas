<?php

namespace Tests\Feature;

use App\Models\Plan;
use App\Models\PlatformAdmin;
use App\Models\Restaurant;
use App\Models\Subscription;
use App\Models\User;
use App\Services\SubscriptionService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Prueba gratis de 14 días con el plan Pro al registrarse.
 */
class PruebaGratisTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Plan::create(['name' => 'free', 'display_name' => 'Gratis', 'max_tables' => 2]);
        Plan::create(['name' => 'basic', 'display_name' => 'Básico', 'price_monthly' => 49000, 'price_yearly' => 470000]);
        Plan::create([
            'name' => 'pro', 'display_name' => 'Pro', 'price_monthly' => 99000, 'price_yearly' => 950000,
            'has_inventory' => true, 'has_reports' => true, 'has_financials' => true,
        ]);
    }

    public function test_un_restaurante_nuevo_arranca_probando_pro_catorce_dias(): void
    {
        $sesion = $this->alta();

        $this->assertSame('pro', $sesion['restaurant']['plan']['name']);
        $this->assertTrue($sesion['restaurant']['plan']['has_inventory']);

        $prueba = Subscription::sole();
        $this->assertTrue($prueba->is_trial);
        $this->assertSame('trialing', $prueba->status);
        $this->assertSame(0.0, (float) $prueba->amount);

        $restaurant = Restaurant::sole();
        $this->assertSame(
            $restaurant->localNow()->addDays(14)->toDateString(),
            $prueba->current_period_end->setTimezone($restaurant->timezone)->toDateString(),
        );
    }

    public function test_el_panel_del_plan_dice_que_es_una_prueba(): void
    {
        $sesion = $this->alta();

        $this->withToken($sesion['token'])->getJson('/api/subscription')
            ->assertOk()
            ->assertJsonPath('subscription.is_trial', true)
            ->assertJsonPath('is_paid', false);
    }

    public function test_al_vencer_la_prueba_cae_al_plan_gratis(): void
    {
        $this->alta();

        $this->travel(15)->days();
        app(SubscriptionService::class)->expireOverdue();

        $this->assertSame('free', Restaurant::sole()->plan->name);
        $this->assertSame('expired', Subscription::sole()->status);
    }

    public function test_durante_la_prueba_puede_pedir_el_basico(): void
    {
        $sesion = $this->alta();

        // Usa Pro, pero lo que paga sería su primer plan: el Básico es subir
        // desde el gratuito, no bajar desde Pro.
        $this->withToken($sesion['token'])
            ->postJson('/api/plan-requests', ['plan' => 'basic', 'billing_cycle' => 'monthly'])
            ->assertCreated();
    }

    public function test_pagar_pro_durante_la_prueba_encadena_tras_ella(): void
    {
        $this->alta();
        $restaurant = Restaurant::sole();
        $prueba     = Subscription::sole();

        $pago = app(SubscriptionService::class)->activate($restaurant, Plan::where('name', 'pro')->first());

        $this->assertTrue($pago->current_period_start->equalTo($prueba->current_period_end));
        $this->assertFalse($pago->is_trial);
    }

    public function test_la_prueba_no_cuenta_como_pago_en_la_plataforma(): void
    {
        $this->alta();

        Sanctum::actingAs(PlatformAdmin::create([
            'name' => 'Dueño', 'email' => 'dueno@test.com', 'password' => 'password-larga', 'is_active' => true,
        ]));

        $this->getJson('/api/plataforma/pagos')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/plataforma/resumen')
            ->assertOk()
            ->assertJsonPath('recurring_month', 0)
            ->assertJsonPath('restaurants.trial', 1);
    }

    public function test_sin_plan_pro_el_registro_sigue_en_el_gratis(): void
    {
        Plan::where('name', 'pro')->update(['is_active' => false]);

        $sesion = $this->alta();

        $this->assertSame('free', $sesion['restaurant']['plan']['name']);
        $this->assertSame(0, Subscription::count());
    }

    private function alta(): array
    {
        return $this->postJson('/api/auth/register', [
            'restaurant_name' => 'Donde Ana', 'admin_name' => 'Ana', 'email' => 'ana@test.com',
            'password' => 'password', 'password_confirmation' => 'password',
        ])->assertCreated()->json();
    }
}
