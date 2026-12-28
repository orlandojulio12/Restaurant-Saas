<?php

namespace Tests\Feature;

use App\Models\FoodCourt;
use App\Models\FoodCourtAdmin;
use App\Models\Plan;
use App\Models\PlanRequest;
use App\Models\PlatformAdmin;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use App\Models\Subscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * El panel de Talva y el flujo de pedir un plan: el cliente solicita, paga por
 * fuera y la plataforma aprueba. Restaurantes y plazoletas, cada uno con sus planes.
 */
class PlataformaTest extends TestCase
{
    use RefreshDatabase;

    private Plan $free;
    private Plan $basic;
    private Plan $pro;
    private Plan $lotePlan;
    private Plan $loteGrande;
    private Restaurant $restaurant;
    private User $admin;
    private PlatformAdmin $plataforma;

    protected function setUp(): void
    {
        parent::setUp();

        $this->free  = Plan::create(['name' => 'free', 'display_name' => 'Gratis', 'max_tables' => 2, 'max_products' => 20, 'price_monthly' => 0, 'price_yearly' => 0]);
        $this->basic = Plan::create(['name' => 'basic', 'display_name' => 'Básico', 'max_tables' => 10, 'price_monthly' => 49000, 'price_yearly' => 470000]);
        $this->pro   = Plan::create(['name' => 'pro', 'display_name' => 'Pro', 'price_monthly' => 99000, 'price_yearly' => 950000]);

        $this->lotePlan   = Plan::create(['name' => 'plazoleta_free', 'audience' => 'food_court', 'display_name' => 'Plazoleta Gratis', 'max_locals' => 2, 'max_shared_tables' => 1, 'price_monthly' => 0, 'price_yearly' => 0]);
        $this->loteGrande = Plan::create(['name' => 'plazoleta_pro', 'audience' => 'food_court', 'display_name' => 'Plazoleta Pro', 'price_monthly' => 299000, 'price_yearly' => 2870000]);

        $this->restaurant = Restaurant::create(['plan_id' => $this->free->id, 'name' => 'El Rincón', 'slug' => 'el-rincon', 'timezone' => 'America/Bogota', 'is_active' => true]);
        $this->admin      = User::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Ana', 'email' => 'ana@rincon.com', 'password' => 'password', 'role' => 'admin']);
        $this->plataforma = PlatformAdmin::create(['name' => 'Orlando', 'email' => 'yo@talva.co', 'password' => 'una-clave-larga', 'is_active' => true]);
    }

    // ── Sesión y aislamiento ────────────────────────────────────────────────

    public function test_entra_con_su_cuenta_y_rechaza_una_clave_mala(): void
    {
        $this->postJson('/api/auth/plataforma/login', ['email' => 'yo@talva.co', 'password' => 'otra'])->assertUnauthorized();

        $token = $this->postJson('/api/auth/plataforma/login', ['email' => 'yo@talva.co', 'password' => 'una-clave-larga'])
            ->assertOk()->json('token');

        $this->withToken($token)->getJson('/api/plataforma/me')->assertOk()->assertJsonPath('admin.email', 'yo@talva.co');
    }

    public function test_ningun_otro_token_entra_a_la_plataforma(): void
    {
        $token = $this->admin->createToken('t')->plainTextToken;
        $this->withToken($token)->getJson('/api/plataforma/resumen')->assertForbidden();

        $lote  = $this->plazoleta();
        $token = $this->adminDeLote($lote)->createToken('t')->plainTextToken;
        $this->withToken($token)->getJson('/api/plataforma/resumen')->assertForbidden();
    }

    public function test_el_token_de_la_plataforma_no_entra_a_un_restaurante_ni_a_un_lote(): void
    {
        $token = $this->plataforma->createToken('t')->plainTextToken;

        $this->withToken($token)->getJson('/api/subscription')->assertForbidden();
        $this->withToken($token)->getJson('/api/plazoleta/plan')->assertForbidden();
    }

    // ── El restaurante pide ─────────────────────────────────────────────────

    public function test_el_restaurante_ve_su_plan_su_uso_y_lo_que_puede_pedir(): void
    {
        Sanctum::actingAs($this->admin);

        $r = $this->getJson('/api/subscription')->assertOk();

        $r->assertJsonPath('plan.name', 'free')
            ->assertJsonPath('usage.tables.limit', 2)
            ->assertJsonCount(3, 'available');

        // Los de plazoleta no se le ofrecen.
        $this->assertNotContains('plazoleta_pro', collect($r->json('available'))->pluck('name'));
    }

    public function test_pide_un_plan_mayor_pero_no_uno_menor_ni_dos_a_la_vez(): void
    {
        $this->restaurant->update(['plan_id' => $this->basic->id]);
        Sanctum::actingAs($this->admin);

        $this->postJson('/api/plan-requests', ['plan' => 'free', 'billing_cycle' => 'monthly'])->assertUnprocessable();
        $this->postJson('/api/plan-requests', ['plan' => 'plazoleta_pro', 'billing_cycle' => 'monthly'])->assertUnprocessable();

        $this->postJson('/api/plan-requests', ['plan' => 'pro', 'billing_cycle' => 'yearly', 'message' => 'Pago por Nequi'])
            ->assertCreated()
            ->assertJsonPath('status', 'pending')
            ->assertJsonPath('requested_by', 'Ana');

        $this->postJson('/api/plan-requests', ['plan' => 'pro', 'billing_cycle' => 'monthly'])->assertUnprocessable();
    }

    public function test_puede_renovar_el_plan_de_pago_que_ya_tiene(): void
    {
        $this->restaurant->update(['plan_id' => $this->basic->id]);
        Sanctum::actingAs($this->admin);

        $this->postJson('/api/plan-requests', ['plan' => 'basic', 'billing_cycle' => 'monthly'])->assertCreated();
    }

    public function test_cancela_la_suya_pero_no_la_de_otro(): void
    {
        $otro = Restaurant::create(['plan_id' => $this->free->id, 'name' => 'Otro', 'slug' => 'otro']);
        $ajena = PlanRequest::create(['restaurant_id' => $otro->id, 'plan_id' => $this->pro->id, 'billing_cycle' => 'monthly']);

        Sanctum::actingAs($this->admin);
        $id = $this->postJson('/api/plan-requests', ['plan' => 'pro', 'billing_cycle' => 'monthly'])->json('id');

        $this->deleteJson("/api/plan-requests/{$ajena->id}")->assertNotFound();
        $this->deleteJson("/api/plan-requests/{$id}")->assertOk()->assertJsonPath('status', 'cancelled');
    }

    public function test_un_mesero_no_pide_planes(): void
    {
        Sanctum::actingAs(User::create(['restaurant_id' => $this->restaurant->id, 'name' => 'M', 'email' => 'm@r.com', 'password' => 'password', 'role' => 'waiter']));

        $this->postJson('/api/plan-requests', ['plan' => 'pro', 'billing_cycle' => 'monthly'])->assertForbidden();
    }

    // ── La plataforma resuelve ──────────────────────────────────────────────

    public function test_aprobar_activa_el_plan_y_guarda_el_pago(): void
    {
        $s = PlanRequest::create(['restaurant_id' => $this->restaurant->id, 'plan_id' => $this->pro->id, 'billing_cycle' => 'yearly']);
        Sanctum::actingAs($this->plataforma);

        $this->getJson('/api/plataforma/solicitudes')->assertOk()
            ->assertJsonPath('data.0.account_name', 'El Rincón')
            ->assertJsonPath('data.0.price', 950000);

        $this->postJson("/api/plataforma/solicitudes/{$s->id}/aprobar", ['reference' => 'NEQUI-1'])
            ->assertOk()->assertJsonPath('status', 'approved');

        $this->assertSame('pro', $this->restaurant->fresh()->plan->name);

        $pago = Subscription::where('restaurant_id', $this->restaurant->id)->sole();
        $this->assertSame('yearly', $pago->billing_cycle);
        $this->assertEquals(950000, $pago->amount);
        $this->assertSame('NEQUI-1', $pago->payment_reference);
        $this->assertSame($pago->id, $s->fresh()->subscription_id);

        // Ya resuelta, no se vuelve a aprobar.
        $this->postJson("/api/plataforma/solicitudes/{$s->id}/aprobar")->assertUnprocessable();
    }

    public function test_cambiar_de_plan_cierra_el_periodo_que_reemplaza(): void
    {
        $servicio = app(\App\Services\SubscriptionService::class);
        $basico   = $servicio->activate($this->restaurant, $this->basic);
        $pro      = $servicio->activate($this->restaurant, $this->pro);

        $this->assertSame('cancelled', $basico->fresh()->status);
        $this->assertSame($pro->id, $servicio->vigente($this->restaurant)->id);

        // Renovar el Pro encadena con su propio periodo, no con el del Básico.
        $renovado = $servicio->activate($this->restaurant, $this->pro);
        $this->assertTrue($renovado->current_period_start->equalTo($pro->current_period_end));
        $this->assertSame('active', $pro->fresh()->status);
    }

    public function test_rechazar_deja_la_nota_y_no_toca_el_plan(): void
    {
        $s = PlanRequest::create(['restaurant_id' => $this->restaurant->id, 'plan_id' => $this->pro->id, 'billing_cycle' => 'monthly']);
        Sanctum::actingAs($this->plataforma);

        $this->postJson("/api/plataforma/solicitudes/{$s->id}/rechazar", ['admin_note' => 'No llegó el pago'])
            ->assertOk()->assertJsonPath('admin_note', 'No llegó el pago');

        $this->assertSame('free', $this->restaurant->fresh()->plan->name);
    }

    public function test_cambia_el_plan_a_mano_y_volver_al_gratuito_da_de_baja(): void
    {
        Sanctum::actingAs($this->plataforma);

        $this->postJson("/api/plataforma/restaurantes/{$this->restaurant->id}/plan", ['plan' => 'basic', 'amount' => 40000])
            ->assertOk()->assertJsonPath('plan', 'basic');
        $this->assertEquals(40000, Subscription::where('restaurant_id', $this->restaurant->id)->sole()->amount);

        $this->postJson("/api/plataforma/restaurantes/{$this->restaurant->id}/plan", ['plan' => 'plazoleta_pro'])->assertUnprocessable();

        $this->postJson("/api/plataforma/restaurantes/{$this->restaurant->id}/plan", ['plan' => 'free'])
            ->assertOk()->assertJsonPath('plan', 'free')->assertJsonPath('expires_at', null);
    }

    public function test_suspender_un_restaurante_le_cierra_el_panel(): void
    {
        $token = $this->admin->createToken('t')->plainTextToken;
        Sanctum::actingAs($this->plataforma);

        $this->putJson("/api/plataforma/restaurantes/{$this->restaurant->id}/estado", ['is_active' => false])
            ->assertOk()->assertJsonPath('is_active', false);

        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/subscription')
            ->assertForbidden()->assertJsonPath('code', 'restaurant_suspended');

        $this->postJson('/api/auth/login', ['email' => 'ana@rincon.com', 'password' => 'password'])
            ->assertForbidden()->assertJsonPath('code', 'restaurant_suspended');
    }

    public function test_lista_y_detalla_restaurantes(): void
    {
        Sanctum::actingAs($this->plataforma);

        $this->getJson('/api/plataforma/restaurantes?buscar=rinc')->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.plan', 'free');

        $this->getJson('/api/plataforma/restaurantes?estado=suspendidos')->assertJsonPath('meta.total', 0);

        $this->getJson("/api/plataforma/restaurantes/{$this->restaurant->id}")->assertOk()
            ->assertJsonPath('admins.0.email', 'ana@rincon.com')
            ->assertJsonPath('usage.tables.limit', 2);
    }

    public function test_el_resumen_cuenta_cuentas_solicitudes_e_ingresos(): void
    {
        PlanRequest::create(['restaurant_id' => $this->restaurant->id, 'plan_id' => $this->pro->id, 'billing_cycle' => 'monthly']);
        Sanctum::actingAs($this->plataforma);

        app(\App\Services\SubscriptionService::class)->activate($this->restaurant, $this->basic);

        $this->getJson('/api/plataforma/resumen')->assertOk()
            ->assertJsonPath('restaurants.total', 1)
            ->assertJsonPath('restaurants.paid', 1)
            ->assertJsonPath('pending_requests', 1)
            ->assertJsonPath('income_month', 49000)
            ->assertJsonPath('recurring_month', 49000);
    }

    // ── Planes ──────────────────────────────────────────────────────────────

    public function test_edita_precios_pero_no_apaga_el_gratuito(): void
    {
        Sanctum::actingAs($this->plataforma);

        $this->putJson("/api/plataforma/planes/{$this->basic->id}", ['price_monthly' => 55000])
            ->assertOk()->assertJsonPath('price_monthly', 55000);

        $this->putJson("/api/plataforma/planes/{$this->free->id}", ['is_active' => false])->assertUnprocessable();
        $this->putJson("/api/plataforma/planes/{$this->lotePlan->id}", ['is_active' => false])->assertUnprocessable();
    }

    public function test_la_lista_publica_separa_restaurantes_de_plazoletas(): void
    {
        $this->assertSame(['free', 'basic', 'pro'], collect($this->getJson('/api/plans')->json())->pluck('name')->all());
        $this->assertSame(['plazoleta_free', 'plazoleta_pro'], collect($this->getJson('/api/plans?para=food_court')->json())->pluck('name')->all());
    }

    // ── Plazoletas ──────────────────────────────────────────────────────────

    public function test_el_lote_sin_plan_asignado_esta_en_el_gratuito_y_ve_su_cupo(): void
    {
        $lote = $this->plazoleta();
        Sanctum::actingAs($this->adminDeLote($lote));

        $this->getJson('/api/plazoleta/plan')->assertOk()
            ->assertJsonPath('plan.name', 'plazoleta_free')
            ->assertJsonPath('usage.shared_tables.limit', 1)
            ->assertJsonPath('usage.locals.limit', 2)
            ->assertJsonCount(2, 'available');
    }

    public function test_el_plan_del_lote_limita_las_mesas_compartidas(): void
    {
        $lote = $this->plazoleta();
        Sanctum::actingAs($this->adminDeLote($lote));

        $this->postJson('/api/plazoleta/mesas', ['number' => '1'])->assertCreated();
        $this->postJson('/api/plazoleta/mesas', ['number' => '2'])
            ->assertForbidden()->assertJsonPath('resource', 'shared_tables');
    }

    public function test_el_plan_del_lote_limita_los_locales_que_se_unen(): void
    {
        $lote = $this->plazoleta();
        foreach ([1, 2] as $i) {
            Restaurant::create(['plan_id' => $this->free->id, 'food_court_id' => $lote->id, 'name' => "L{$i}", 'slug' => "l{$i}"]);
        }

        $this->postJson('/api/auth/register', [
            'restaurant_name' => 'El Tercero', 'admin_name' => 'Luz', 'email' => 'luz@x.com',
            'password' => 'secreto123', 'password_confirmation' => 'secreto123',
            'food_court_code' => $lote->join_code,
        ])->assertUnprocessable()->assertJsonValidationErrors('food_court_code');
    }

    public function test_el_lote_pide_su_plan_y_la_plataforma_lo_aprueba(): void
    {
        $lote = $this->plazoleta();
        Sanctum::actingAs($this->adminDeLote($lote));

        $this->postJson('/api/plazoleta/plan-requests', ['plan' => 'pro', 'billing_cycle' => 'monthly'])->assertUnprocessable();
        $id = $this->postJson('/api/plazoleta/plan-requests', ['plan' => 'plazoleta_pro', 'billing_cycle' => 'monthly'])
            ->assertCreated()->json('id');

        Sanctum::actingAs($this->plataforma);
        $this->getJson('/api/plataforma/solicitudes')->assertJsonPath('data.0.type', 'food_court');
        $this->postJson("/api/plataforma/solicitudes/{$id}/aprobar")->assertOk();

        $this->assertSame('plazoleta_pro', $lote->fresh()->plan->name);
        $this->assertSame(1, Subscription::where('food_court_id', $lote->id)->count());

        // Sin tope ya: la segunda mesa entra.
        Sanctum::actingAs($lote->admins()->first());
        $this->postJson('/api/plazoleta/mesas', ['number' => '1'])->assertCreated();
        $this->postJson('/api/plazoleta/mesas', ['number' => '2'])->assertCreated();
    }

    public function test_al_vencer_el_lote_vuelve_al_gratuito_de_plazoleta(): void
    {
        $lote = $this->plazoleta();
        $s = app(\App\Services\SubscriptionService::class)->activate($lote, $this->loteGrande);
        $s->update(['current_period_end' => now()->subDay()]);

        $this->artisan('subscriptions:expire')->assertSuccessful();

        $this->assertSame('plazoleta_free', $lote->fresh()->plan->name);
    }

    public function test_suspender_un_lote_le_cierra_el_panel(): void
    {
        $lote = $this->plazoleta();
        $admin = $this->adminDeLote($lote);
        Sanctum::actingAs($this->plataforma);

        $this->putJson("/api/plataforma/plazoletas/{$lote->id}/estado", ['is_active' => false])->assertOk();

        Sanctum::actingAs($admin);
        $this->getJson('/api/plazoleta/plan')->assertForbidden()->assertJsonPath('code', 'food_court_suspended');
    }

    public function test_el_comando_crea_la_cuenta_de_la_plataforma(): void
    {
        $this->artisan('platform:admin', ['email' => 'nuevo@talva.co', '--password' => 'corta'])->assertFailed();
        $this->artisan('platform:admin', ['email' => 'nuevo@talva.co', '--password' => 'una-clave-buena', '--name' => 'Ops'])->assertSuccessful();

        $this->assertTrue(PlatformAdmin::where('email', 'nuevo@talva.co')->exists());
    }

    private function plazoleta(): FoodCourt
    {
        return FoodCourt::create(['name' => 'Lote', 'slug' => 'lote-' . Str::random(5), 'join_code' => FoodCourt::nuevoCodigo(), 'timezone' => 'America/Bogota']);
    }

    private function adminDeLote(FoodCourt $lote): FoodCourtAdmin
    {
        return FoodCourtAdmin::create(['food_court_id' => $lote->id, 'name' => 'Marta', 'email' => Str::random(6) . '@lote.com', 'password' => 'secreta123', 'is_active' => true]);
    }
}
