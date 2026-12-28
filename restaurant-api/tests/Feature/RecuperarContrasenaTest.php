<?php

namespace Tests\Feature;

use App\Mail\RecuperarContrasena;
use App\Models\Plan;
use App\Models\Restaurant;
use App\Models\User;
use App\Models\UserPasswordReset;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/**
 * Recuperar la contraseña por correo.
 */
class RecuperarContrasenaTest extends TestCase
{
    use RefreshDatabase;

    private Restaurant $restaurant;
    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();

        Mail::fake();
        config(['app.frontend_url' => 'https://talva.test']);

        $plan = Plan::create(['name' => 'free', 'display_name' => 'Gratis']);

        $this->restaurant = Restaurant::create([
            'plan_id' => $plan->id, 'name' => 'El Rincón', 'slug' => 'el-rincon', 'timezone' => 'America/Bogota',
        ]);

        $this->admin = User::create([
            'restaurant_id' => $this->restaurant->id, 'name' => 'Ana', 'email' => 'ana@test.com',
            'password' => 'vieja-clave', 'role' => 'admin', 'is_active' => true,
        ]);
    }

    public function test_un_correo_desconocido_recibe_la_misma_respuesta_y_no_se_envia_nada(): void
    {
        $conocido = $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com'])->assertOk()->json('message');
        $extrano  = $this->postJson('/api/auth/forgot-password', ['email' => 'nadie@test.com'])->assertOk()->json('message');

        // Si las respuestas difirieran, el formulario diría qué correos tienen cuenta.
        $this->assertSame($conocido, $extrano);
        Mail::assertSentCount(1);
    }

    public function test_el_enlace_del_correo_cambia_la_contrasena_y_cierra_las_sesiones(): void
    {
        $this->admin->createToken('movil');

        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com'])->assertOk();

        $token = $this->tokenDelCorreo();

        $this->postJson('/api/auth/reset-password', [
            'token' => $token, 'password' => 'nueva-clave', 'password_confirmation' => 'nueva-clave',
        ])->assertOk()->assertJsonPath('email', 'ana@test.com');

        // Quien recupera una cuenta suele hacerlo porque otro la tenía.
        $this->assertSame(0, $this->admin->tokens()->count());

        $this->postJson('/api/auth/login', ['email' => 'ana@test.com', 'password' => 'nueva-clave'])->assertOk();
    }

    public function test_el_enlace_sirve_una_sola_vez(): void
    {
        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com']);
        $token = $this->tokenDelCorreo();

        $datos = ['token' => $token, 'password' => 'nueva-clave', 'password_confirmation' => 'nueva-clave'];

        $this->postJson('/api/auth/reset-password', $datos)->assertOk();
        $this->postJson('/api/auth/reset-password', $datos)->assertUnprocessable()->assertJsonValidationErrors('token');
    }

    public function test_un_enlace_vencido_no_sirve(): void
    {
        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com']);
        $token = $this->tokenDelCorreo();

        $this->travel(61)->minutes();

        $this->postJson('/api/auth/reset-password', [
            'token' => $token, 'password' => 'nueva-clave', 'password_confirmation' => 'nueva-clave',
        ])->assertUnprocessable()->assertJsonValidationErrors('token');
    }

    public function test_pedirlo_otra_vez_invalida_el_enlace_anterior(): void
    {
        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com']);
        $primero = $this->tokenDelCorreo();

        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com']);

        $this->postJson('/api/auth/reset-password', [
            'token' => $primero, 'password' => 'nueva-clave', 'password_confirmation' => 'nueva-clave',
        ])->assertUnprocessable();
    }

    public function test_la_base_guarda_el_hash_y_no_el_token(): void
    {
        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com']);
        $token = $this->tokenDelCorreo();

        $this->assertDatabaseMissing('user_password_resets', ['token_hash' => $token]);
        $this->assertDatabaseHas('user_password_resets', ['token_hash' => hash('sha256', $token)]);
    }

    public function test_quien_administra_dos_restaurantes_recibe_un_enlace_por_cada_uno(): void
    {
        $otro = Restaurant::create([
            'plan_id' => $this->restaurant->plan_id, 'name' => 'La Esquina', 'slug' => 'la-esquina', 'timezone' => 'America/Bogota',
        ]);

        User::create([
            'restaurant_id' => $otro->id, 'name' => 'Ana', 'email' => 'ana@test.com',
            'password' => 'otra-clave', 'role' => 'admin', 'is_active' => true,
        ]);

        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com']);

        Mail::assertSent(RecuperarContrasena::class, function (RecuperarContrasena $m) {
            $nombres = array_column($m->enlaces, 'restaurante');
            sort($nombres);

            return $nombres === ['El Rincón', 'La Esquina'];
        });

        $this->assertSame(2, UserPasswordReset::count());
    }

    public function test_un_usuario_desactivado_no_recibe_enlace(): void
    {
        $this->admin->update(['is_active' => false]);

        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com'])->assertOk();

        Mail::assertNothingSent();
    }

    public function test_el_enlace_apunta_al_panel(): void
    {
        $this->postJson('/api/auth/forgot-password', ['email' => 'ana@test.com']);

        Mail::assertSent(RecuperarContrasena::class, fn(RecuperarContrasena $m) =>
            str_starts_with($m->enlaces[0]['enlace'], 'https://talva.test/restablecer?token='));
    }

    private function tokenDelCorreo(): string
    {
        $token = null;

        Mail::assertSent(RecuperarContrasena::class, function (RecuperarContrasena $m) use (&$token) {
            parse_str((string) parse_url($m->enlaces[0]['enlace'], PHP_URL_QUERY), $q);
            $token = $q['token'] ?? null;

            return true;
        });

        $this->assertNotNull($token);

        return $token;
    }
}
