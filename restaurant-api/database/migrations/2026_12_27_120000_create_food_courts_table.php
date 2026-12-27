<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('food_courts', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->string('name', 150);
            $table->string('slug', 150)->unique();
            // El código que un local escribe para unirse a la plazoleta.
            $table->string('join_code', 20)->unique();
            $table->string('logo_url', 500)->nullable();
            $table->string('brand_color', 7)->nullable();
            $table->string('cover_url', 500)->nullable();
            $table->string('address', 255)->nullable();
            $table->string('city', 100)->nullable();
            $table->string('country', 60)->default('CO');
            $table->string('currency', 10)->default('COP');
            $table->string('timezone', 50)->default('America/Bogota');
            // Cada plazoleta tiene sus reglas; nacen con las más prudentes.
            $table->boolean('table_code_required')->default(true);
            $table->boolean('waiter_confirm')->default(true);
            $table->boolean('staff_cross_orders')->default(true);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('food_courts');
    }
};
