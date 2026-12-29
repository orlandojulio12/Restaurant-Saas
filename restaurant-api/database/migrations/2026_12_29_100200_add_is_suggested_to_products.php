<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Productos que la carta ofrece en el carrito («¿Algo más?»).
 *
 * Los elige el dueño, sin algoritmo: sabe qué bebida o postre quiere empujar,
 * y una sugerencia que nadie entiende de dónde sale no se usa.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->boolean('is_suggested')->default(false)->after('is_available');
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->dropColumn('is_suggested');
        });
    }
};
