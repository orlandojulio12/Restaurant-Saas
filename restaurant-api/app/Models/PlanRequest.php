<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PlanRequest extends Model
{
    /** El de la base: sin esto, la solicitud recién creada sale sin estado. */
    protected $attributes = ['status' => 'pending'];

    protected $fillable = [
        'restaurant_id',
        'food_court_id',
        'plan_id',
        'billing_cycle',
        'status',
        'message',
        'requested_by',
        'admin_note',
        'resolved_by',
        'resolved_at',
        'subscription_id',
    ];

    protected function casts(): array
    {
        return [
            'resolved_at' => 'datetime',
        ];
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

    public function resolver(): BelongsTo
    {
        return $this->belongsTo(PlatformAdmin::class, 'resolved_by');
    }

    public function subscription(): BelongsTo
    {
        return $this->belongsTo(Subscription::class);
    }
}
