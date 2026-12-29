<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Un lote con fecha de vencimiento. `remaining` baja con cada salida, FEFO. */
class IngredientBatch extends Model
{
    protected $fillable = [
        'restaurant_id',
        'ingredient_id',
        'quantity',
        'remaining',
        'expires_on',
        'unit_cost',
    ];

    protected function casts(): array
    {
        return [
            'quantity'   => 'decimal:3',
            'remaining'  => 'decimal:3',
            'expires_on' => 'date',
            'unit_cost'  => 'decimal:2',
        ];
    }

    public function ingredient(): BelongsTo
    {
        return $this->belongsTo(Ingredient::class);
    }
}
