<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Un plato compartido entre varios comensales.
 *
 * Se divide moviendo dinero, no platos: la línea original conserva sus
 * unidades y su parte del precio, y cada comensal recibe una línea con
 * `quantity = 0` y su parte. Así el inventario, el costo y el ranking de
 * productos cuentan el plato una vez sin tocar sus consultas, y el cobro por
 * comensal (`order_ids`) sigue funcionando tal cual.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('order_items', function (Blueprint $table) {
            // Entre cuántos se dividió; nulo si no se compartió.
            $table->unsignedTinyInteger('shared_parts')->nullable()->after('subtotal');
            // En las partes: la línea de la que salen.
            $table->foreignId('shared_from_id')->nullable()->after('shared_parts')
                ->constrained('order_items')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('order_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('shared_from_id');
            $table->dropColumn('shared_parts');
        });
    }
};
