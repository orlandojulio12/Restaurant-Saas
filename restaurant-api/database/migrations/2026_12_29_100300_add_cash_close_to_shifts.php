<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * El turno de caja pasa a cuadrar el efectivo.
 *
 * `shifts` existía desde el principio sin uso. Se abre con una base, y al
 * cerrarlo quien cuenta escribe lo que hay sin ver lo esperado (cierre ciego):
 * si viera la cifra, contaría hasta llegar a ella. Lo esperado y la diferencia
 * se calculan y se guardan en el cierre, junto con lo cobrado por método.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('shifts', function (Blueprint $table) {
            $table->decimal('opening_cash', 12, 2)->default(0)->after('ended_at');
            $table->decimal('counted_cash', 12, 2)->nullable()->after('opening_cash');
            $table->decimal('expected_cash', 12, 2)->nullable()->after('counted_cash');
            $table->decimal('difference', 12, 2)->nullable()->after('expected_cash');
            $table->json('totals')->nullable()->after('difference');
            $table->foreignId('closed_by')->nullable()->after('totals')->constrained('users')->nullOnDelete();
            $table->index(['restaurant_id', 'ended_at']);
        });
    }

    public function down(): void
    {
        Schema::table('shifts', function (Blueprint $table) {
            $table->dropIndex(['restaurant_id', 'ended_at']);
            $table->dropConstrainedForeignId('closed_by');
            $table->dropColumn(['opening_cash', 'counted_cash', 'expected_cash', 'difference', 'totals']);
        });
    }
};
