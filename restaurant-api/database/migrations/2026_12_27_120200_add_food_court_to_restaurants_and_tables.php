<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Si la plazoleta desaparece, sus locales siguen como restaurantes sueltos.
        Schema::table('restaurants', function (Blueprint $table) {
            $table->foreignId('food_court_id')->nullable()->constrained('food_courts')->nullOnDelete();
        });

        // La mesa de plazoleta no es de ningún local. Que tenga exactamente un
        // dueño lo vigila RestaurantTable al guardar.
        Schema::table('tables', function (Blueprint $table) {
            $table->unsignedBigInteger('restaurant_id')->nullable()->change();
            $table->foreignId('food_court_id')->nullable()->constrained('food_courts')->cascadeOnDelete();
            $table->unique(['food_court_id', 'number']);
        });
    }

    public function down(): void
    {
        // Las mesas de plazoleta no caben en el esquema anterior.
        DB::table('tables')->whereNull('restaurant_id')->delete();

        Schema::table('tables', function (Blueprint $table) {
            $table->dropForeign(['food_court_id']);
            $table->dropUnique(['food_court_id', 'number']);
            $table->dropColumn('food_court_id');
            $table->unsignedBigInteger('restaurant_id')->nullable(false)->change();
        });

        Schema::table('restaurants', function (Blueprint $table) {
            $table->dropConstrainedForeignId('food_court_id');
        });
    }
};
