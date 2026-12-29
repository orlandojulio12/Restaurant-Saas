<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Subscription extends Model
{
    /** Recién creada no se relee de la base: sin esto, is_trial saldría nulo. */
    protected $attributes = ['is_trial' => false];

    protected $fillable = [
        'restaurant_id',
        'food_court_id',
        'plan_id',
        'status',
        'is_trial',
        'billing_cycle',
        'current_period_start',
        'current_period_end',
        'cancelled_at',
        'payment_reference',
        'amount',
    ];

    protected function casts(): array
    {
        return [
            'current_period_start' => 'datetime',
            'current_period_end'   => 'datetime',
            'cancelled_at'         => 'datetime',
            'amount'               => 'decimal:2',
            'is_trial'             => 'boolean',
        ];
    }

    public function getIsActiveAttribute(): bool
    {
        return in_array($this->status, ['active', 'trialing']);
    }

    public function restaurant(): BelongsTo
    {
        return $this->belongsTo(Restaurant::class);
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(Plan::class);
    }

    public function foodCourt(): BelongsTo
    {
        return $this->belongsTo(FoodCourt::class);
    }
}
