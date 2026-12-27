<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tables', function (Blueprint $table) {
            // Código de 4 cifras de la sesión abierta; null = mesa sin abrir.
            $table->string('session_code', 4)->nullable();
            $table->timestamp('session_opened_at')->nullable();
            // Aviso pendiente al mesero (waiter | bill). Uno solo por mesa.
            $table->string('call_type', 16)->nullable();
            $table->timestamp('called_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tables', function (Blueprint $table) {
            $table->dropColumn(['session_code', 'session_opened_at', 'call_type', 'called_at']);
        });
    }
};
