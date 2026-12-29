<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Una foto de carta leída con Claude: cuenta para el tope y para el gasto. */
class MenuImport extends Model
{
    protected $fillable = [
        'restaurant_id',
        'user_id',
        'model',
        'input_tokens',
        'output_tokens',
        'dishes_found',
        'ok',
    ];

    protected function casts(): array
    {
        return ['ok' => 'boolean'];
    }
}
