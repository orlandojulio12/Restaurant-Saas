<?php

namespace App\Services\Carta;

/**
 * Convierte la foto de una carta en categorías y platos.
 *
 * Es una interfaz para que los tests no hablen con Anthropic: la
 * implementación real es LectorClaude y se enlaza en AppServiceProvider.
 */
interface LeeCartas
{
    /**
     * @param string $jpeg   la foto, ya reducida y en JPEG
     * @param string $moneda código ISO del restaurante, para leer los precios
     *
     * @return array{
     *     es_carta: bool,
     *     categorias: list<array{nombre: string, platos: list<array{nombre: string, descripcion: ?string, precio: ?float}>}>,
     *     modelo: string,
     *     tokens_entrada: int,
     *     tokens_salida: int,
     * }
     *
     * @throws CartaNoLeida
     */
    public function leer(string $jpeg, string $moneda): array;

    /** Si hay credenciales para leer. Sin ellas la función se apaga sola. */
    public function disponible(): bool;
}
