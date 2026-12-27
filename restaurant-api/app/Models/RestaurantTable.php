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
