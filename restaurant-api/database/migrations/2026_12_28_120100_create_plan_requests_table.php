<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Lo que un restaurante o una plazoleta pide desde su panel y el
        // administrador de la plataforma aprueba al recibir el pago, que llega
        // por fuera. Lleva uno de los dos titulares, nunca ambos.
        Schema::create('plan_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('restaurant_id')->nullable()->constrained('restaurants')->cascadeOnDelete();
            $table->foreignId('food_court_id')->nullable()->constrained('food_courts')->cascadeOnDelete();
            $table->foreignId('plan_id')->constrained('plans');
            $table->enum('billing_cycle', ['monthly', 'yearly'])->default('monthly');
            $table->enum('status', ['pending', 'approved', 'rejected', 'cancelled'])->default('pending');
            $table->text('message')->nullable();
            // El nombre y no una clave: quien pide puede ser personal de un
            // local o administrador de un lote, que viven en tablas distintas.
            $table->string('requested_by', 100)->nullable();
            $table->text('admin_note')->nullable();
            $table->foreignId('resolved_by')->nullable()->constrained('platform_admins')->nullOnDelete();
            $table->timestamp('resolved_at')->nullable();
            $table->foreignId('subscription_id')->nullable()->constrained('subscriptions')->nullOnDelete();
            $table->timestamps();

            $table->index(['restaurant_id', 'status']);
            $table->index(['food_court_id', 'status']);
            $table->index('status');
        });

        // El importe cobrado: sin él no hay forma de saber cuánto entró, y los
        // precios del plan pueden cambiar después del pago.
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->decimal('amount', 12, 2)->nullable()->after('payment_reference');
        });
    }

    public function down(): void
    {
        Schema::table('subscriptions', function (Blueprint $table) {
            $table->dropColumn('amount');
        });

        Schema::dropIfExists('plan_requests');
    }
};
