<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            PlanSeeder::class,
            RestaurantSeeder::class,
            UserSeeder::class,
            MenuSeeder::class,
            TableSeeder::class,
        ]);

        // Solo en local: en un servidor la cuenta se crea a mano con
        // `php artisan platform:admin`, nunca con una contraseña conocida.
        if (app()->isLocal()) {
            \App\Models\PlatformAdmin::firstOrCreate(
                ['email' => 'superadmin@test.com'],
                ['name' => 'Super admin', 'password' => 'password', 'is_active' => true],
            );
        }
    }
}
