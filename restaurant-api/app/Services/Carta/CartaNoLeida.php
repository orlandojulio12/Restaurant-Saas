<?php

namespace App\Services\Carta;

use RuntimeException;

/**
 * La foto no dio una carta: Claude la rechazó, la salida no cumplió el
 * esquema o la API falló. Lleva los tokens gastados, que se cobran igual.
 */
class CartaNoLeida extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly int $tokensEntrada = 0,
        public readonly int $tokensSalida = 0,
        public readonly bool $gastoTokens = true,
    ) {
        parent::__construct($message);
    }
}
