<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Plan extends Model
{
    protected $fillable = [
        'name',
        'audience',
        'display_name',
        'max_tables',
        'max_products',
        'max_daily_orders',
        'max_locals',
        'max_shared_tables',
        'has_whatsapp',
        'has_inventory',
        'has_reports',
        'has_financials',
        'has_menu_import',
        'price_monthly',
        'price_yearly',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'has_whatsapp'   => 'boolean',
            'has_inventory'  => 'boolean',
            'has_reports'    => 'boolean',
            'has_financials' => 'boolean',
            'has_menu_import' => 'boolean',
            'is_active'      => 'boolean',
            'price_monthly'  => 'decimal:2',
            'price_yearly'   => 'decimal:2',
        ];
    }

    /** Para quién se vende: un restaurante suelto o una plazoleta. */
    public const AUDIENCES = ['restaurant', 'food_court'];

    public function restaurants(): HasMany
    {
        return $this->hasMany(Restaurant::class);
    }

    /**
     * La forma en que se muestra un plan, igual en la portada, en el panel del
     * restaurante y en el de la plataforma. 0 en un cupo = ilimitado.
     */
    public function toPublicArray(): array
    {
        return [
            'id'               => $this->id,
            'name'             => $this->name,
            'audience'         => $this->audience ?? 'restaurant',
            'display_name'     => $this->display_name,
            'price_monthly'    => (float) $this->price_monthly,
            'price_yearly'     => (float) $this->price_yearly,
            'max_tables'       => (int) $this->max_tables,
            'max_products'     => (int) $this->max_products,
            'max_daily_orders' => (int) $this->max_daily_orders,
            'max_locals'       => (int) $this->max_locals,
            'max_shared_tables' => (int) $this->max_shared_tables,
            'has_whatsapp'     => (bool) $this->has_whatsapp,
            'has_inventory'    => (bool) $this->has_inventory,
            'has_reports'      => (bool) $this->has_reports,
            'has_financials'   => (bool) $this->has_financials,
            'has_menu_import'  => (bool) $this->has_menu_import,
            'is_active'        => (bool) ($this->is_active ?? true),
        ];
    }
}
