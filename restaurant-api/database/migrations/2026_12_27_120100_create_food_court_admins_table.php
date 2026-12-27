<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Aparte de `users`: quien administra la plazoleta no pertenece a ningún
        // local, y `users` se aísla entera por restaurant_id.
        Schema::create('food_court_admins', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->foreignId('food_court_id')->constrained('food_courts')->cascadeOnDelete();
            $table->string('name', 100);
            $table->string('email', 150)->unique();
            $table->string('password');
            $table->boolean('is_active')->default(true);
            $table->timestamp('last_login_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('food_court_admins');
    }
};
