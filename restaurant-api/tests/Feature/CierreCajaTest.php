<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Payment;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Cierre de caja ciego por turno.
 */
class CierreCajaTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private User $caja;

    protected function setUp(): void
    {
        parent::setUp();

        $plan = Plan::create(['name' => 'pro', 'display_name' => 'Pro']);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'Mío', 'slug' => 'mio', 'timezone' => 'America/Bogota',
        ]);

        $this->caja = User::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Caja', 'email' => 'caja@test.com',
            'password' => 'password', 'role' => 'cashier',
        ]);

        Sanctum::actingAs($this->caja);
    }

    public function test_abrir_cobrar_y_cerrar_con_faltante(): void
    {
        $id = $this->postJson('/api/shifts', ['opening_cash' => 100000])->assertCreated()->json('id');

        // Efectivo: cuenta de 40.000 y 3.000 de propina; paga con 50.000 y se
        // devuelven 7.000. Al cajón entran 43.000: la propina también.
        $this->pago('cash', amount: 50000, cambio: 7000, propina: 3000);
        $this->pago('card', amount: 30000);

        // Durante el turno no se dice cuánto debería haber.
        $this->getJson('/api/shifts/current')
            ->assertOk()
            ->assertJsonPath('shift.id', $id)
            ->assertJsonPath('shift.payments', 2)
            ->assertJsonMissingPath('shift.expected_cash');

        // Esperado: 100.000 + 43.000 = 143.000. Cuenta 140.000.
        $this->postJson("/api/shifts/{$id}/close", ['counted_cash' => 140000])
            ->assertOk()
            ->assertJsonPath('expected_cash', 143000)
            ->assertJsonPath('difference', -3000)
            ->assertJsonPath('totals.cash.amount', 43000)
            ->assertJsonPath('totals.cash.tips', 3000)
            ->assertJsonPath('totals.card.amount', 30000)
            ->assertJsonPath('closed_by', 'Caja');

        $this->getJson('/api/shifts/current')->assertJsonPath('shift', null);
    }

    public function test_solo_una_caja_abierta_a_la_vez(): void
    {
        $this->postJson('/api/shifts', ['opening_cash' => 0])->assertCreated();
        $this->postJson('/api/shifts', ['opening_cash' => 0])->assertStatus(409);
    }

    public function test_no_se_cierra_dos_veces(): void
    {
        $id = $this->postJson('/api/shifts', ['opening_cash' => 0])->json('id');

        $this->postJson("/api/shifts/{$id}/close", ['counted_cash' => 0])->assertOk();
        $this->postJson("/api/shifts/{$id}/close", ['counted_cash' => 0])->assertStatus(409);
    }

    public function test_los_pagos_de_antes_del_turno_no_cuentan(): void
    {
        $viejo = $this->pago('cash', amount: 99000);
        $viejo->forceFill(['created_at' => now()->subHour()])->save();

        $id = $this->postJson('/api/shifts', ['opening_cash' => 20000])->json('id');

        $this->postJson("/api/shifts/{$id}/close", ['counted_cash' => 20000])
            ->assertJsonPath('expected_cash', 20000)
            ->assertJsonPath('difference', 0);
    }

    public function test_la_cocina_no_abre_caja_y_el_historial_es_del_admin(): void
    {
        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Cocina', 'email' => 'cocina@test.com',
            'password' => 'password', 'role' => 'kitchen',
        ]));
        $this->postJson('/api/shifts', ['opening_cash' => 0])->assertForbidden();

        Sanctum::actingAs($this->caja);
        $this->getJson('/api/shifts')->assertForbidden();
    }

    public function test_no_se_cierra_la_caja_de_otro_restaurante(): void
    {
        $otro = Restaurant::create([
            'plan_id' => $this->restaurant->plan_id, 'name' => 'Ajeno', 'slug' => 'ajeno', 'timezone' => 'America/Bogota',
        ]);
        $ajeno = User::create([
            'restaurant_id' => $otro->id, 'name' => 'Otra', 'email' => 'otra@test.com',
            'password' => 'password', 'role' => 'cashier',
        ]);

        Sanctum::actingAs($ajeno);
        $id = $this->postJson('/api/shifts', ['opening_cash' => 0])->json('id');

        Sanctum::actingAs($this->caja);
        $this->postJson("/api/shifts/{$id}/close", ['counted_cash' => 0])->assertForbidden();
    }

    private function pago(string $metodo, float $amount, float $cambio = 0, float $propina = 0): Payment
    {
        $categoria = Category::firstOrCreate(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos']);
        $producto  = Product::firstOrCreate(
            ['restaurant_id' => $this->restaurant->id, 'name' => 'Plato'],
            ['category_id' => $categoria->id, 'price' => 1000],
        );

        $total = $amount - $cambio - $propina;
        $order = Order::create([
            'restaurant_id' => $this->restaurant->id, 'type' => 'counter', 'status' => 'closed',
            'subtotal' => $total, 'total' => $total,
        ]);

        return Payment::create([
            'restaurant_id' => $this->restaurant->id, 'order_id' => $order->id, 'cashier_id' => $this->caja->id,
            'method' => $metodo, 'amount' => $amount, 'change_amount' => $cambio, 'tip_amount' => $propina,
        ]);
    }
}
