<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\MenuImport;
use App\Models\Plan;
use App\Models\Product;
use App\Models\Restaurant;
use App\Models\User;
use App\Services\Carta\CartaNoLeida;
use App\Services\Carta\LeeCartas;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Carta desde foto, con un lector falso: nunca se habla con Anthropic. */
class CartaFotoTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private User $admin;
    private LectorFalso $lector;

    protected function setUp(): void
    {
        parent::setUp();

        Carbon::setTestNow(Carbon::parse('2026-08-16 12:00', 'America/Bogota')->utc());
        config(['services.anthropic.menu_monthly_limit' => 3]);

        $pro = Plan::create([
            'name' => 'pro', 'display_name' => 'Pro',
            'max_tables' => 0, 'max_products' => 0, 'max_daily_orders' => 0,
            'has_menu_import' => true,
        ]);

        $this->restaurant = Restaurant::create([
            'plan_id' => $pro->id, 'name' => 'Mío', 'slug' => 'mio',
            'timezone' => 'America/Bogota', 'currency' => 'COP',
        ]);

        $this->admin = User::create([
            'restaurant_id' => $this->restaurant->id,
            'name' => 'Admin', 'email' => 'admin@test.com',
            'password' => 'password', 'role' => 'admin',
        ]);
        Sanctum::actingAs($this->admin);

        $this->lector = new LectorFalso();
        $this->app->instance(LeeCartas::class, $this->lector);
    }

    private function foto(): UploadedFile
    {
        return UploadedFile::fake()->image('carta.jpg', 3000, 2000);
    }

    public function test_lee_la_foto_y_devuelve_un_borrador_sin_crear_nada(): void
    {
        Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Bebidas']);

        $this->post('/api/menu-import/read', ['photo' => $this->foto()])
            ->assertOk()
            ->assertJsonPath('categories.0.name', 'Entradas')
            ->assertJsonPath('categories.0.exists', false)
            ->assertJsonPath('categories.0.products.0.name', 'Empanadas')
            ->assertJsonPath('categories.0.products.0.price', 6000)
            ->assertJsonPath('categories.0.products.1.price', null)
            ->assertJsonPath('categories.1.exists', true)
            ->assertJsonPath('usage.used', 1)
            ->assertJsonPath('usage.remaining', 2);

        $this->assertSame(0, Product::count());
        $this->assertSame('COP', $this->lector->moneda);

        // Lo que llega a Claude va reducido: lado largo de 1568.
        [$ancho, $alto] = getimagesizefromstring($this->lector->jpeg);
        $this->assertSame(1568, max($ancho, $alto));

        $registro = MenuImport::sole();
        $this->assertSame(1800, $registro->input_tokens);
        $this->assertSame(3, $registro->dishes_found);
        $this->assertTrue($registro->ok);
    }

    public function test_marca_los_platos_que_ya_estan_en_la_carta(): void
    {
        $cat = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Otra']);
        Product::create([
            'restaurant_id' => $this->restaurant->id, 'category_id' => $cat->id,
            'name' => 'empanadas ', 'price' => 5000,
        ]);

        $this->post('/api/menu-import/read', ['photo' => $this->foto()])
            ->assertOk()
            ->assertJsonPath('categories.0.products.0.exists', true)
            ->assertJsonPath('categories.0.products.1.exists', false);
    }

    public function test_el_tope_mensual_corta_y_se_renueva_con_el_mes_del_restaurante(): void
    {
        for ($i = 0; $i < 3; $i++) {
            $this->post('/api/menu-import/read', ['photo' => $this->foto()])->assertOk();
        }

        $this->post('/api/menu-import/read', ['photo' => $this->foto()])
            ->assertStatus(429)
            ->assertJsonPath('error', 'tope_mensual');

        $this->assertSame(3, $this->lector->llamadas);

        // El 1 de septiembre a las 00:30 en Bogotá ya es otro mes, aunque en UTC
        // también; a las 23:30 del 31 de agosto todavía no.
        Carbon::setTestNow(Carbon::parse('2026-08-31 23:30', 'America/Bogota')->utc());
        $this->post('/api/menu-import/read', ['photo' => $this->foto()])->assertStatus(429);

        Carbon::setTestNow(Carbon::parse('2026-09-01 00:30', 'America/Bogota')->utc());
        $this->post('/api/menu-import/read', ['photo' => $this->foto()])->assertOk();
    }

    public function test_una_foto_que_no_es_carta_cuenta_y_avisa(): void
    {
        $this->lector->respuesta = ['es_carta' => false, 'categorias' => []];

        $this->post('/api/menu-import/read', ['photo' => $this->foto()])
            ->assertStatus(422)
            ->assertJsonPath('error', 'sin_platos')
            ->assertJsonPath('usage.used', 1);

        $this->assertFalse(MenuImport::sole()->ok);
    }

    public function test_si_claude_no_responde_bien_no_se_cobra_si_no_gasto_tokens(): void
    {
        $this->lector->falla = new CartaNoLeida('No pudimos leer la foto ahora.', gastoTokens: false);
        $this->post('/api/menu-import/read', ['photo' => $this->foto()])
            ->assertStatus(422)->assertJsonPath('error', 'no_leida');
        $this->assertSame(0, MenuImport::count());

        $this->lector->falla = new CartaNoLeida('No pudimos leer esa foto.', 1500, 300);
        $this->post('/api/menu-import/read', ['photo' => $this->foto()])->assertStatus(422);
        $this->assertSame(300, MenuImport::sole()->output_tokens);
    }

    public function test_sin_clave_la_funcion_dice_que_no_esta_configurada(): void
    {
        $this->lector->hayClave = false;

        $this->getJson('/api/menu-import')
            ->assertOk()
            ->assertJsonPath('available', false);

        $this->post('/api/menu-import/read', ['photo' => $this->foto()])
            ->assertStatus(503)
            ->assertJsonPath('error', 'no_configurada');
    }

    public function test_solo_pro_y_solo_admin(): void
    {
        $basico = Plan::create([
            'name' => 'basic', 'display_name' => 'Básico',
            'max_tables' => 10, 'max_products' => 100, 'max_daily_orders' => 0,
        ]);
        $this->restaurant->update(['plan_id' => $basico->id]);

        $this->getJson('/api/menu-import')->assertStatus(403)->assertJsonPath('feature', 'menu_import');

        $this->restaurant->update(['plan_id' => Plan::where('name', 'pro')->value('id')]);

        Sanctum::actingAs(User::create([
            'restaurant_id' => $this->restaurant->id,
            'name' => 'Mozo', 'email' => 'mozo@test.com',
            'password' => 'password', 'role' => 'waiter',
        ]));
        $this->getJson('/api/menu-import')->assertStatus(403);
    }

    public function test_guarda_el_borrador_revisado_y_reutiliza_las_categorias(): void
    {
        $bebidas = Category::create(['restaurant_id' => $this->restaurant->id, 'name' => 'Bebidas', 'sort_order' => 4]);

        $this->postJson('/api/menu-import', [
            'categories' => [
                ['name' => 'Entradas', 'products' => [
                    ['name' => 'Empanadas', 'description' => 'De pipián', 'price' => 6000],
                    ['name' => 'Patacón', 'description' => '', 'price' => 9000],
                ]],
                ['name' => ' bebidas', 'products' => [
                    ['name' => 'Limonada', 'description' => null, 'price' => 5000],
                ]],
            ],
        ])
            ->assertCreated()
            ->assertJsonPath('categories_created', 1)
            ->assertJsonPath('products_created', 3);

        $entradas = Category::where('name', 'Entradas')->sole();
        $this->assertSame(5, $entradas->sort_order);
        $this->assertSame(2, $entradas->products()->count());
        $this->assertNull(Product::where('name', 'Patacón')->value('description'));
        $this->assertSame($bebidas->id, Product::where('name', 'Limonada')->value('category_id'));
        $this->assertSame(2, Category::count());
    }

    public function test_guardar_exige_precio_en_cada_plato(): void
    {
        $this->postJson('/api/menu-import', [
            'categories' => [['name' => 'Entradas', 'products' => [['name' => 'Empanadas', 'price' => null]]]],
        ])->assertUnprocessable()->assertJsonValidationErrors('categories.0.products.0.price');

        $this->assertSame(0, Category::count());
    }

    public function test_guardar_respeta_el_cupo_de_platos_del_plan(): void
    {
        Plan::where('name', 'pro')->update(['max_products' => 2]);

        $this->postJson('/api/menu-import', [
            'categories' => [['name' => 'Entradas', 'products' => [
                ['name' => 'A', 'price' => 1], ['name' => 'B', 'price' => 1], ['name' => 'C', 'price' => 1],
            ]]],
        ])->assertStatus(403)->assertJsonPath('resource', 'products');

        $this->assertSame(0, Product::count());
    }

    public function test_no_toca_la_carta_de_otro_restaurante(): void
    {
        $otro = Restaurant::create(['plan_id' => $this->restaurant->plan_id, 'name' => 'Otro', 'slug' => 'otro']);
        Category::create(['restaurant_id' => $otro->id, 'name' => 'Entradas']);

        $this->postJson('/api/menu-import', [
            'categories' => [['name' => 'Entradas', 'products' => [['name' => 'Empanadas', 'price' => 6000]]]],
        ])->assertCreated()->assertJsonPath('categories_created', 1);

        $this->assertSame($this->restaurant->id, Product::sole()->restaurant_id);
        $this->assertSame(
            $this->restaurant->id,
            Category::find(Product::sole()->category_id)->restaurant_id,
        );
    }
}

class LectorFalso implements LeeCartas
{
    public bool $hayClave = true;
    public ?CartaNoLeida $falla = null;
    public int $llamadas = 0;
    public ?string $jpeg = null;
    public ?string $moneda = null;

    public array $respuesta = [
        'es_carta'   => true,
        'categorias' => [
            ['nombre' => 'Entradas', 'platos' => [
                ['nombre' => 'Empanadas', 'descripcion' => 'De pipián', 'precio' => 6000],
                ['nombre' => 'Patacón', 'descripcion' => null, 'precio' => null],
                ['nombre' => '  ', 'descripcion' => null, 'precio' => 1],
            ]],
            ['nombre' => 'Bebidas', 'platos' => [
                ['nombre' => 'Limonada', 'descripcion' => '', 'precio' => -5],
            ]],
            ['nombre' => 'Vacía', 'platos' => []],
        ],
    ];

    public function disponible(): bool
    {
        return $this->hayClave;
    }

    public function leer(string $jpeg, string $moneda): array
    {
        $this->llamadas++;
        $this->jpeg   = $jpeg;
        $this->moneda = $moneda;

        if ($this->falla) {
            throw $this->falla;
        }

        return [...$this->respuesta, 'modelo' => 'claude-opus-5-6', 'tokens_entrada' => 1800, 'tokens_salida' => 2400];
    }
}
