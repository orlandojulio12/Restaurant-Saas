<?php

namespace Tests\Feature;

use App\Models\FoodCourt;
use App\Models\FoodCourtAdmin;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\RestaurantTable;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * La plazoleta: varios locales independientes que comparten las mesas.
 *
 * Una mesa es de un restaurante suelto o de la plazoleta, nunca de los dos ni
 * de nadie: de eso depende saber quién la atiende y a quién se le cobra.
 */
class PlazoletaModeloTest extends TestCase
{
    use RefreshDatabase;

    public function test_una_mesa_de_plazoleta_no_tiene_restaurante(): void
    {
        $plazoleta = $this->plazoleta();
        $mesa = RestaurantTable::create([
            'food_court_id' => $plazoleta->id, 'number' => '5', 'qr_code' => (string) Str::uuid(),
        ]);

        $this->assertTrue($mesa->esDePlazoleta());
        $this->assertNull($mesa->restaurant_id);
        $this->assertTrue($plazoleta->tables->contains($mesa));
        $this->assertTrue($mesa->foodCourt->is($plazoleta));
    }

    public function test_una_mesa_sin_dueno_no_se_guarda(): void
    {
        $this->expectException(\LogicException::class);
        RestaurantTable::create(['number' => '1', 'qr_code' => (string) Str::uuid()]);
    }

    public function test_una_mesa_con_dos_duenos_no_se_guarda(): void
    {
        $this->expectException(\LogicException::class);
        RestaurantTable::create([
            'restaurant_id' => $this->restaurante()->id, 'food_court_id' => $this->plazoleta()->id,
            'number' => '1', 'qr_code' => (string) Str::uuid(),
        ]);
    }

    public function test_el_numero_de_mesa_es_unico_por_plazoleta(): void
    {
        $una  = $this->plazoleta();
        $otra = $this->plazoleta();
        $crear = fn (FoodCourt $plazoleta) => RestaurantTable::create([
            'food_court_id' => $plazoleta->id, 'number' => '5', 'qr_code' => (string) Str::uuid(),
        ]);

        $crear($una);
        $this->assertTrue($crear($otra)->exists);

        $this->expectException(QueryException::class);
        $crear($una);
    }

    public function test_el_codigo_de_plazoleta_es_unico_y_legible(): void
    {
        $codigo = FoodCourt::nuevoCodigo();

        $this->assertMatchesRegularExpression('/^[A-Z]{4}-\d{4}$/', $codigo);
        // Sin I ni O: dictadas de viva voz se confunden con 1 y 0.
        $this->assertDoesNotMatchRegularExpression('/[IO]/', $codigo);
    }

    public function test_un_restaurante_suelto_no_es_de_plazoleta(): void
    {
        $this->assertFalse($this->restaurante()->esDePlazoleta());
    }

    public function test_un_local_y_un_admin_cuelgan_de_la_plazoleta(): void
    {
        $plazoleta = $this->plazoleta();
        $local = $this->restaurante();
        $local->update(['food_court_id' => $plazoleta->id]);

        $admin = FoodCourtAdmin::create([
            'food_court_id' => $plazoleta->id, 'name' => 'Marta',
            'email' => 'marta@lote.com', 'password' => 'secreta123',
        ]);

        $this->assertTrue($local->esDePlazoleta());
        $this->assertTrue($local->foodCourt->is($plazoleta));
        $this->assertTrue($plazoleta->restaurants->contains($local));
        $this->assertTrue($plazoleta->admins->contains($admin));
        $this->assertTrue($admin->foodCourt->is($plazoleta));
        $this->assertTrue(Hash::check('secreta123', $admin->password));
        $this->assertArrayNotHasKey('password', $admin->toArray());
        $this->assertNotEmpty($admin->createToken('panel')->plainTextToken);

        // Los tres ajustes nacen encendidos y llegan como booleanos.
        $plazoleta->refresh();
        $this->assertTrue($plazoleta->table_code_required);
        $this->assertTrue($plazoleta->waiter_confirm);
        $this->assertTrue($plazoleta->staff_cross_orders);
    }

    private function plazoleta(): FoodCourt
    {
        $codigo = FoodCourt::nuevoCodigo();

        return FoodCourt::create([
            'name' => 'El Lote', 'slug' => 'el-lote-' . Str::lower($codigo), 'join_code' => $codigo,
        ]);
    }

    private function restaurante(): Restaurant
    {
        $plan = Plan::firstOrCreate(['name' => 'pro'], ['display_name' => 'Pro']);

        return Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'El Carbonazo', 'slug' => 'carbonazo-' . Str::random(6),
        ]);
    }
}
