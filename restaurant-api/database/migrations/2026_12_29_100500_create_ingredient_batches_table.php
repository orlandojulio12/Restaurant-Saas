<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lotes con fecha de vencimiento, para rotar FEFO (lo que vence primero sale primero).
 *
 * `ingredients.stock` sigue siendo la cifra que manda; los lotes solo siguen la
 * parte que tiene fecha. Así un ingrediente sin vencimiento (la sal) no obliga
 * a nadie a inventarse lotes, y las salidas de siempre no cambian de forma.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ingredient_batches', function (Blueprint $table) {
            $table->id();
            $table->foreignId('restaurant_id')->constrained('restaurants');
            $table->foreignId('ingredient_id')->constrained('ingredients')->cascadeOnDelete();
            $table->decimal('quantity', 12, 3);
            $table->decimal('remaining', 12, 3);
            $table->date('expires_on');
            $table->decimal('unit_cost', 12, 2)->default(0);
            $table->timestamps();

            $table->index(['ingredient_id', 'expires_on']);
            $table->index(['restaurant_id', 'expires_on']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ingredient_batches');
    }
};
