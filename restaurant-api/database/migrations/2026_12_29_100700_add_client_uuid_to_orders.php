<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pedidos sin conexión: el panel guarda en cola el pedido que el mesero tomó
 * sin señal y lo reenvía al volver. Si un envío llegó al servidor pero la
 * respuesta se perdió, el reintento traería un duplicado a la cocina; con el
 * identificador que pone el dispositivo, el segundo devuelve el primero.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->uuid('client_uuid')->nullable()->after('diner_name');
            $table->unique(['restaurant_id', 'client_uuid']);
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $table) {
            $table->dropUnique(['restaurant_id', 'client_uuid']);
            $table->dropColumn('client_uuid');
        });
    }
};
