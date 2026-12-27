<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;

    protected $fillable = [
        'restaurant_id',
        'name',
        'email',
        'password',
        'role',
        'avatar_url',
        'is_active',
        'last_login_at',
    ];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected function casts(): array
    {
        return [
            'is_active'     => 'boolean',
            'last_login_at' => 'datetime',
            'password'      => 'hashed',
        ];
    }

    public function restaurant(): BelongsTo
    {
        return $this->belongsTo(Restaurant::class);
    }

    /**
     * La regla única sobre quién opera una mesa: las de su restaurante y, si
     * éste es un local de plazoleta, las de esa plazoleta. Comparar
     * restaurant_id a pelo no sirve: las de plazoleta lo tienen nulo.
     *
     * El rol lo filtran las rutas, con una excepción: la cocina no opera mesas
     * de plazoleta, porque su cuenta junta los pedidos de otros locales.
     */
    public function puedeAtenderMesa(RestaurantTable $mesa): bool
    {
        if (!$mesa->esDePlazoleta()) {
            return $mesa->restaurant_id === $this->restaurant_id;
        }

        if ($this->role === 'kitchen') {
            return false;
        }

        // La mesa trae plazoleta, así que un restaurante suelto (nulo) no coincide.
        return $this->restaurant?->food_court_id === $mesa->food_court_id;
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class);
    }

    public function shifts(): HasMany
    {
        return $this->hasMany(Shift::class);
    }
}
