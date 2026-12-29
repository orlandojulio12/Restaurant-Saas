<?php

namespace Database\Seeders;

use App\Models\Plan;
use Illuminate\Database\Seeder;

class PlanSeeder extends Seeder
{
    public function run(): void
    {
        $plans = [
            [
                'name'             => 'free',
                'display_name'     => 'Gratis',
                'max_tables'       => 2,
                'max_products'     => 20,
                'max_daily_orders' => 20,
                'has_whatsapp'     => false,
                'has_inventory'    => false,
                'has_reports'      => false,
                'has_financials'   => false,
                'has_menu_import'  => false,
                'price_monthly'    => 0,
                'price_yearly'     => 0,
            ],
            [
                'name'             => 'basic',
                'display_name'     => 'Básico',
                'max_tables'       => 10,
                'max_products'     => 100,
                'max_daily_orders' => 0,
                'has_whatsapp'     => true,
                'has_inventory'    => false,
                'has_reports'      => true,
                'has_financials'   => false,
                'has_menu_import'  => false,
                'price_monthly'    => 49000,
                'price_yearly'     => 470000,
            ],
            [
                'name'             => 'pro',
                'display_name'     => 'Pro',
                'max_tables'       => 0,
                'max_products'     => 0,
                'max_daily_orders' => 0,
                'has_whatsapp'     => true,
                'has_inventory'    => true,
                'has_reports'      => true,
                'has_financials'   => true,
                'has_menu_import'  => true,
                'price_monthly'    => 99000,
                'price_yearly'     => 950000,
            ],

            // ── Plazoletas ─────────────────────────────────────────────────
            // Se venden aparte: limitan los locales que se unen al lote y sus
            // mesas compartidas. Precios de partida: se ajustan desde el panel
            // de la plataforma, no aquí.
            [
                'name'              => 'plazoleta_free',
                'audience'          => 'food_court',
                'display_name'      => 'Plazoleta Gratis',
                'max_locals'        => 3,
                'max_shared_tables' => 10,
                'price_monthly'     => 0,
                'price_yearly'      => 0,
            ],
            [
                'name'              => 'plazoleta_basic',
                'audience'          => 'food_court',
                'display_name'      => 'Plazoleta',
                'max_locals'        => 12,
                'max_shared_tables' => 60,
                'price_monthly'     => 149000,
                'price_yearly'      => 1430000,
            ],
            [
                'name'              => 'plazoleta_pro',
                'audience'          => 'food_court',
                'display_name'      => 'Plazoleta Pro',
                'max_locals'        => 0,
                'max_shared_tables' => 0,
                'price_monthly'     => 299000,
                'price_yearly'      => 2870000,
            ],
        ];

        foreach ($plans as $plan) {
            // firstOrCreate y no updateOrCreate: los precios y límites se editan
            // desde el panel de la plataforma, y volver a sembrar (la API lo
            // hace al arrancar con SEED_DEMO) no debe pisarlos.
            Plan::firstOrCreate(['name' => $plan['name']], $plan);
        }
    }
}
