<?php

namespace App\Events;

use App\Models\RestaurantTable;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PrivateChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcast;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class TableStatusUpdated implements ShouldBroadcast
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(public RestaurantTable $table) {}

    public function broadcastOn(): array
    {
        // Una mesa de plazoleta no es de nadie: avisa a la sala de cada local
        // del lote, que es donde la miran sus meseros.
        if ($this->table->food_court_id !== null) {
            return \App\Models\Restaurant::where('food_court_id', $this->table->food_court_id)
                ->pluck('id')
                ->map(fn($id) => new PrivateChannel("restaurant.{$id}.tables"))
                ->all();
        }

        return [
            new PrivateChannel("restaurant.{$this->table->restaurant_id}.tables"),
        ];
    }

    public function broadcastAs(): string
    {
        return 'table.status.updated';
    }

    public function broadcastWith(): array
    {
        return [
            'table_id'     => $this->table->id,
            'table_number' => $this->table->number,
            'status'       => $this->table->status,
            'call_type'    => $this->table->call_type,
            'called_at'    => $this->table->called_at,
        ];
    }
}