<?php

namespace Tests\Feature;

use App\Models\AdditionalGroup;
use App\Models\Category;
use App\Models\Order;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\RestaurantSetting;
use App\Models\RestaurantTable;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Lo agotado no entra a la cocina, venga de donde venga el pedido. El panel y
 * la carta ya lo esconden, pero un pedido que esperó en la cola sin señal, o un
 * carrito guardado en el móvil desde antes, puede traerlo.
 */
class PlatosAgotadosTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private RestaurantTable $mesa;
    private Product $ajiaco;
    private Product $tresLeches;

    protected function setUp(): void
    {
        parent::setUp();

        $plan = Plan::create(['name' => 'pro', 'display_name' => 'Pro', 'max_daily_orders' => 0]);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'El Rincón', 'slug' => 'el-rincon',
            'timezone' => 'America/Bogota', 'is_active' => true,
        ]);

        $categoria = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Platos', 'is_active' => true]);

        $this->ajiaco = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Ajiaco', 'price' => 18000,
        ]);
        $this->tresLeches = Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $categoria->id,
            'name' => 'Tres Leches', 'price' => 8000, 'is_available' => false,
        ]);

        $this->mesa = RestaurantTable::create([
            'restaurant_id' => $this->restaurant->id, 'number' => '5', 'capacity' => 4,
            'qr_code' => Str::uuid()->toString(),
        ]);

        RestaurantSetting::updateOrCreate(
            ['restaurant_id' => $this->restaurant->id, 'key_name' => 'qr_table_code'],
            ['value' => '0'],
        );

        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Mozo', 'email' => 'mozo@test.com',
            'password' => 'password', 'role' => 'waiter',
        ]));
    }

    public function test_el_personal_no_puede_pedir_un_plato_agotado(): void
    {
        $this->postJson('/api/orders', [
            'type'  => 'counter',
            'items' => [
                ['product_id' => $this->ajiaco->id, 'quantity' => 1],
                ['product_id' => $this->tresLeches->id, 'quantity' => 2],
            ],
        ])
            ->assertStatus(422)
            ->assertJsonPath('error', 'agotado')
            ->assertJsonPath('products', ['Tres Leches'])
            ->assertJsonPath('message', 'Se agotó Tres Leches. Quítalo del pedido y vuelve a enviarlo.');

        $this->assertSame(0, Order::count());
    }

    public function test_una_opcion_agotada_tambien_se_rechaza(): void
    {
        $grupo  = AdditionalGroup::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Acompañantes']);
        $arroz  = $grupo->additionals()->create(['name' => 'Arroz', 'extra_price' => 0]);
        $tajada = $grupo->additionals()->create(['name' => 'Tajada', 'extra_price' => 1000, 'is_available' => false]);

        $this->postJson('/api/orders', [
            'type'  => 'counter',
            'items' => [['product_id' => $this->ajiaco->id, 'quantity' => 1, 'additionals' => [$arroz->id, $tajada->id]]],
        ])
            ->assertStatus(422)
            ->assertJsonPath('error', 'agotado')
            ->assertJsonPath('additionals', ['Tajada']);

        $this->postJson('/api/orders', [
            'type'  => 'counter',
            'items' => [['product_id' => $this->ajiaco->id, 'quantity' => 1, 'additionals' => [$arroz->id]]],
        ])->assertCreated();
    }

    public function test_la_carta_del_qr_tampoco_lo_deja_pasar(): void
    {
        $this->postJson('/api/orders/qr', [
            'restaurant_slug' => 'el-rincon',
            'qr_code'         => $this->mesa->qr_code,
            'items'           => [['product_id' => $this->tresLeches->id, 'quantity' => 1]],
        ])->assertStatus(422)->assertJsonPath('error', 'agotado');

        $this->assertSame(0, Order::count());
    }

    public function test_un_pedido_ya_recibido_se_devuelve_aunque_despues_se_agote(): void
    {
        // El reenvío de la cola no debe convertir en error un pedido que ya
        // está en la cocina: el plato se agotó después, no antes.
        $uuid = (string) Str::uuid();
        $pedido = fn() => $this->postJson('/api/orders', [
            'type'        => 'counter',
            'client_uuid' => $uuid,
            'items'       => [['product_id' => $this->ajiaco->id, 'quantity' => 1]],
        ]);

        $id = $pedido()->assertCreated()->json('id');
        $this->ajiaco->update(['is_available' => false]);

        $pedido()->assertOk()->assertJsonPath('id', $id);
        $this->assertSame(1, Order::count());
    }
}
