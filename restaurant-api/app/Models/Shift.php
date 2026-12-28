<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Turno de caja: se abre con una base y se cierra contando el efectivo a ciegas.
 * Hay como mucho uno abierto por restaurante (`ended_at` nulo).
 */
class Shift extends Model
{
    protected $fillable = [
        'restaurant_id',
        'user_id',
        'started_at',
        'ended_at',
        'notes',
        'opening_cash',
        'counted_cash',
        'expected_cash',
        'difference',
        'totals',
        'closed_by',
    ];

    protected function casts(): array
    {
        return [
            'started_at'    => 'datetime',
            'ended_at'      => 'datetime',
            'opening_cash'  => 'decimal:2',
            'counted_cash'  => 'decimal:2',
            'expected_cash' => 'decimal:2',
            'difference'    => 'decimal:2',
            'totals'        => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function closer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'closed_by');
    }

    public function restaurant(): BelongsTo
    {
        return $this->belongsTo(Restaurant::class);
    }
}
