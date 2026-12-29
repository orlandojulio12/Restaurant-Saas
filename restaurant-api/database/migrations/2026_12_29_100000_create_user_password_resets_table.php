<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Enlaces para recuperar la contraseña.
 *
 * No sirve la tabla `password_reset_tokens` de Laravel: va por correo, y aquí
 * el correo es único por restaurante, no global. Quien administra dos locales
 * con el mismo correo necesita un enlace por cada uno, así que el token cuelga
 * del usuario.
 *
 * Se guarda el hash del token, nunca el token: quien lea la base no puede
 * entrar en ninguna cuenta.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('user_password_resets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('token_hash', 64)->unique();
            $table->dateTime('expires_at');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_password_resets');
    }
};
