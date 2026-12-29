<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Carta desde foto: la función del plan y el registro de cada lectura.
 *
 * Cada lectura le cuesta dinero a la plataforma (la API de Claude cobra por
 * uso), así que se guarda una fila por foto leída: de ahí sale el tope
 * mensual y el gasto real en tokens.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('plans', function (Blueprint $table) {
            $table->boolean('has_menu_import')->default(false)->after('has_financials');
        });

        // Solo Pro. El sembrado usa firstOrCreate y no toca un plan que ya
        // existe, así que el servidor lo recibe por aquí.
        DB::table('plans')->where('name', 'pro')->update(['has_menu_import' => true]);

        Schema::create('menu_imports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('restaurant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('model', 60);
            $table->unsignedInteger('input_tokens')->default(0);
            $table->unsignedInteger('output_tokens')->default(0);
            $table->unsignedSmallInteger('dishes_found')->default(0);
            $table->boolean('ok')->default(true);
            $table->timestamps();

            $table->index(['restaurant_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('menu_imports');

        Schema::table('plans', function (Blueprint $table) {
            $table->dropColumn('has_menu_import');
        });
    }
};
