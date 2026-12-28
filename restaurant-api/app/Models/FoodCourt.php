<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * La plazoleta: locales independientes, cada uno con su caja, que comparten mesas.
 */
class FoodCourt extends Model
{
    protected $fillable = [
        'plan_id',
        'name',
        'slug',
        'join_code',
        'logo_url',
        'brand_color',
        'cover_url',
        'address',
        'city',
        'country',
        'currency',
        'timezone',
        'table_code_required',
        'waiter_confirm',
        'staff_cross_orders',
        'is_active',
    ];

    /**
     * Los mismos valores por defecto que la base: sin esto, una plazoleta recién
     * creada los trae en null hasta un refresh(), y null se lee como apagado.
     */
    protected $attributes = [
        'table_code_required' => true,
        'waiter_confirm'      => true,
        'staff_cross_orders'  => true,
        'is_active'           => true,
    ];

    protected function casts(): array
    {
        return [
            'table_code_required' => 'boolean',
            'waiter_confirm'      => 'boolean',
            'staff_cross_orders'  => 'boolean',
            'is_active'           => 'boolean',
        ];
    }

    /**
     * Un código libre del tipo ABCD-1234.
     *
     * Se dicta de viva voz y se escribe a mano, así que las letras van sin I ni O
     * para que no se confundan con 1 y 0.
     */
    public static function nuevoCodigo(): string
    {
        $letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

        do {
            $codigo = '';
            for ($i = 0; $i < 4; $i++) {
                $codigo .= $letras[random_int(0, strlen($letras) - 1)];
            }
            $codigo .= '-' . str_pad((string) random_int(0, 9999), 4, '0', STR_PAD_LEFT);
        } while (static::where('join_code', $codigo)->exists());

        return $codigo;
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(Plan::class);
    }

    /** "Ahora" en la zona del lote, igual que `Restaurant::localNow()`. */
    public function localNow(): Carbon
    {
        return Carbon::now($this->timezone ?: 'UTC');
    }

    public function restaurants(): HasMany
    {
        return $this->hasMany(Restaurant::class);
    }

    public function tables(): HasMany
    {
        return $this->hasMany(RestaurantTable::class);
    }

    public function admins(): HasMany
    {
        return $this->hasMany(FoodCourtAdmin::class);
    }
}
