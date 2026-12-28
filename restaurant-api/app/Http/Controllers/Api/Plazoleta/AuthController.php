<?php

namespace App\Http\Controllers\Api\Plazoleta;

use App\Http\Controllers\Controller;
use App\Models\FoodCourt;
use App\Models\FoodCourtAdmin;
use App\Models\Plan;
use App\Services\SubscriptionService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    /**
     * Registrar una plazoleta y su administrador.
     *
     * Gemelo del alta de restaurante: ruta pública que devuelve el token, así
     * que quien se registra queda dentro sin iniciar sesión aparte.
     */
    public function register(Request $request): JsonResponse
    {
        $data = $request->validate([
            'food_court_name' => ['required', 'string', 'max:150'],
            'slug'            => ['nullable', 'string', 'max:150', 'alpha_dash', 'unique:food_courts,slug'],
            'address'         => ['nullable', 'string', 'max:255'],
            'city'            => ['nullable', 'string', 'max:100'],
            'country'         => ['nullable', 'string', 'max:60'],
            'currency'        => ['nullable', 'string', 'max:10'],
            'timezone'        => ['nullable', 'string', 'max:50', 'timezone'],

            'admin_name'      => ['required', 'string', 'max:100'],
            // Único en toda la tabla: el login no pregunta de qué plazoleta.
            'email'           => ['required', 'email', 'max:150', 'unique:food_court_admins,email'],
            'password'        => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        $admin = DB::transaction(function () use ($data) {
            $plazoleta = FoodCourt::create([
                'plan_id'   => Plan::where('name', SubscriptionService::PLAN_POR_DEFECTO_PLAZOLETA)->value('id'),
                'name'      => $data['food_court_name'],
                'slug'      => $data['slug'] ?? $this->slugDisponible($data['food_court_name']),
                'join_code' => FoodCourt::nuevoCodigo(),
                'address'   => $data['address'] ?? null,
                'city'      => $data['city'] ?? null,
                'country'   => $data['country']  ?? 'CO',
                'currency'  => $data['currency'] ?? 'COP',
                'timezone'  => $data['timezone'] ?? 'America/Bogota',
            ]);

            return FoodCourtAdmin::create([
                'food_court_id' => $plazoleta->id,
                'name'          => $data['admin_name'],
                'email'         => $data['email'],
                'password'      => $data['password'],
                'is_active'     => true,
            ]);
        });

        return response()->json($this->entrar($admin), 201);
    }

    public function login(Request $request): JsonResponse
    {
        $request->validate([
            'email'    => 'required|email',
            'password' => 'required|string',
        ]);

        $admin = FoodCourtAdmin::where('email', $request->email)->first();

        if (!$admin || !Hash::check($request->password, $admin->password)) {
            return response()->json(['message' => 'Credenciales incorrectas.'], 401);
        }

        // Después de la contraseña: así el estado de una cuenta no se le revela
        // a quien solo conoce el correo.
        if (!$admin->is_active) {
            return response()->json([
                'message' => 'Tu cuenta está desactivada. Contacta al administrador.',
            ], 403);
        }

        if (!$admin->foodCourt->is_active) {
            return response()->json([
                'message' => 'Esta plazoleta está suspendida. Escríbenos para reactivarla.',
                'code'    => 'food_court_suspended',
            ], 403);
        }

        return response()->json($this->entrar($admin));
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json($this->sesion($request->user(), null));
    }

    public function logout(Request $request): Response
    {
        $request->user()->currentAccessToken()->delete();

        return response()->noContent();
    }

    /** Anota la entrada y abre la sesión con un token nuevo. */
    private function entrar(FoodCourtAdmin $admin): array
    {
        $admin->update(['last_login_at' => now()]);

        return $this->sesion($admin, $admin->createToken('auth_token')->plainTextToken);
    }

    /**
     * Respuesta común de sesión: la usan registro, login y /plazoleta/me.
     */
    private function sesion(FoodCourtAdmin $admin, ?string $token): array
    {
        $plazoleta = $admin->foodCourt;

        $payload = [
            'admin' => [
                'id'    => $admin->id,
                'name'  => $admin->name,
                'email' => $admin->email,
            ],
            'food_court' => [
                'id'        => $plazoleta->id,
                'name'      => $plazoleta->name,
                'slug'      => $plazoleta->slug,
                'join_code' => $plazoleta->join_code,
                'currency'  => $plazoleta->currency,
                'timezone'  => $plazoleta->timezone,
                'logo_url'  => $plazoleta->logo_url,
            ],
        ];

        return $token ? ['token' => $token, ...$payload] : $payload;
    }

    /**
     * Deriva un slug del nombre y le añade sufijo hasta que quede libre.
     */
    private function slugDisponible(string $nombre): string
    {
        $base = Str::slug($nombre) ?: 'plazoleta';
        $slug = $base;
        $n    = 2;

        while (FoodCourt::where('slug', $slug)->exists()) {
            $slug = "{$base}-{$n}";
            $n++;
        }

        return $slug;
    }
}
