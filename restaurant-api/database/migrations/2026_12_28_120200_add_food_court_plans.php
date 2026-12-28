<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Los planes de plazoleta se venden aparte de los de restaurante: lo
        // que limitan es cuántos locales se unen y cuántas mesas compartidas hay.
        Schema::table('plans', function (Blueprint $table) {
            $table->string('audience', 20)->default('restaurant')->after('name');
            $table->unsignedInteger('max_locals')->default(0)->after('max_daily_orders');
            $table->unsignedInteger('max_shared_tables')->default(0)->after('max_locals');
            $table->index('audience');
        });

        // Nulo = el plan gratuito de plazoleta (se resuelve al leerlo), así las
        // plazoletas que ya existían no necesitan relleno.
        Schema::table('food_courts', function (Blueprint $table) {
            $table->foreignId('plan_id')->nullable()->after('id')->constrained('plans')->nullOnDelete();
        });

        // Una suscripción es de un restaurante o de una plazoleta.
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->foreignId('restaurant_id')->nullable()->change();
            $table->foreignId('food_court_id')->nullable()->after('restaurant_id')
                ->constrained('food_courts')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('food_court_id');
        });

        Schema::table('food_courts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('plan_id');
        });

        Schema::table('plans', function (Blueprint $table) {
            $table->dropIndex(['audience']);
            $table->dropColumn(['audience', 'max_locals', 'max_shared_tables']);
        });
    }
};
