<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // La propina va aparte del importe del pedido: no es venta del
        // restaurante sino del equipo, y los reportes no deben sumarla.
        Schema::table('payments', function (Blueprint $table) {
            $table->decimal('tip_amount', 12, 2)->default(0)->after('change_amount');
        });

        // Una prueba gratis no es un pago: marcarla deja fuera del libro de
        // pagos y del ingreso recurrente lo que nadie pagó. El estado no basta,
        // porque al vencer pasa a `expired` como cualquier otra.
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->boolean('is_trial')->default(false)->after('status');
        });
    }

    public function down(): void
    {
        Schema::table('payments', fn(Blueprint $table) => $table->dropColumn('tip_amount'));
        Schema::table('subscriptions', fn(Blueprint $table) => $table->dropColumn('is_trial'));
    }
};
