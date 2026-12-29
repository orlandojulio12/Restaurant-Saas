<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Mail\RecuperarContrasena;
use App\Models\User;
use App\Models\UserPasswordReset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Recuperar la contraseña por correo.
 *
 * Dos reglas que no conviene relajar:
 *
 * - **La respuesta es la misma exista o no el correo.** Si no, el formulario
 *   serviría para averiguar qué correos tienen cuenta.
 * - **Cambiarla cierra todas las sesiones.** Quien recupera una cuenta suele
 *   hacerlo porque otro la tenía; dejarle el token abierto no arregla nada.
 */
class PasswordResetController extends Controller
{
    /** Lo que dura el enlace. */
    public const MINUTOS = 60;

    private const RESPUESTA = 'Si el correo tiene una cuenta, te enviamos un enlace para elegir una contraseña nueva.';

    public function solicitar(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'email', 'max:150'],
        ]);

        // El mismo correo puede administrar varios restaurantes: uno por cada
        // cuenta activa. Un restaurante suspendido no recupera nada.
        $usuarios = User::with('restaurant:id,name,is_active')
            ->where('email', $data['email'])
            ->where('is_active', true)
            ->get()
            ->filter(fn(User $u) => $u->restaurant?->is_active)
            ->values();

        if ($usuarios->isEmpty()) {
            return response()->json(['message' => self::RESPUESTA]);
        }

        $enlaces = DB::transaction(fn() => $usuarios->map(function (User $u) {
            // Pedirlo otra vez invalida el anterior: solo vale el último.
            UserPasswordReset::where('user_id', $u->id)->delete();

            $token = Str::random(64);

            UserPasswordReset::create([
                'user_id'    => $u->id,
                'token_hash' => hash('sha256', $token),
                'expires_at' => now()->addMinutes(self::MINUTOS),
            ]);

            return [
                'restaurante' => $u->restaurant->name,
                'enlace'      => rtrim((string) config('app.frontend_url'), '/') . '/restablecer?token=' . $token,
            ];
        })->all());

        // Un fallo del correo no se le cuenta a quien pregunta: la respuesta
        // distinta delataría que la cuenta existe. Queda en el registro.
        try {
            Mail::to($data['email'])->send(
                new RecuperarContrasena($usuarios->first()->name, $enlaces, self::MINUTOS)
            );
        } catch (\Throwable $e) {
            Log::error('No se pudo enviar el correo de recuperación.', ['error' => $e->getMessage()]);
        }

        return response()->json(['message' => self::RESPUESTA]);
    }

    public function restablecer(Request $request): JsonResponse
    {
        $data = $request->validate([
            'token'    => ['required', 'string', 'size:64'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        $reset = UserPasswordReset::with('user')
            ->where('token_hash', hash('sha256', $data['token']))
            ->first();

        if (!$reset || $reset->expires_at->isPast() || !$reset->user?->is_active) {
            throw ValidationException::withMessages([
                'token' => 'El enlace no es válido o ya venció. Pide uno nuevo.',
            ]);
        }

        $user = $reset->user;

        DB::transaction(function () use ($user, $data) {
            $user->update(['password' => $data['password']]);

            // Sirve una vez, y se van también los demás enlaces pendientes.
            UserPasswordReset::where('user_id', $user->id)->delete();

            $user->tokens()->delete();
        });

        return response()->json([
            'message' => 'Listo. Ya puedes entrar con tu contraseña nueva.',
            'email'   => $user->email,
        ]);
    }
}
