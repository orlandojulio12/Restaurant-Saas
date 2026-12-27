<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class RestaurantTable extends Model
{
    protected $table = 'tables';

    protected $fillable = [
        'restaurant_id',
        'food_court_id',
        'zone_id',
        'number',
        'capacity',
        'qr_code',
        'status',
        'session_code',
        'session_opened_at',
        'call_type',
        'called_at',
    ];

    protected $casts = [
        'session_opened_at' => 'datetime',
        'called_at'         => 'datetime',
    ];

    /**
     * Una mesa es de un restaurante o de una plazoleta, nunca de los dos ni de
     * nadie. La base no lo puede exigir igual en SQLite y MySQL: se vigila aquí.
     * Las escrituras por query builder se saltan este control.
     */
    protected static function booted(): void
    {
        static::saving(function (self $mesa) {
            if (($mesa->restaurant_id === null) === ($mesa->food_court_id === null)) {
                throw new \LogicException('La mesa debe tener restaurant_id o food_court_id, y solo uno.');
            }
        });
    }

    public function foodCourt(): BelongsTo
    {
        return $this->belongsTo(FoodCourt::class);
    }

    public function esDePlazoleta(): bool
    {
        return $this->food_court_id !== null;
    }

    public function restaurant(): BelongsTo
    {
        return $this->belongsTo(Restaurant::class);
    }

    public function zone(): BelongsTo
    {
        return $this->belongsTo(Zone::class);
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class, 'table_id');
    }
}
