<?php

namespace App\Services\Carta;

use Anthropic\Client;
use Anthropic\Core\Exceptions\APIException;
use GuzzleHttp\Client as GuzzleClient;
use Illuminate\Support\Facades\Log;
use Psr\Http\Client\ClientInterface;

/**
 * Lee la foto de una carta con la API de Claude y devuelve un borrador.
 *
 * Usa salidas estructuradas (output_config.format): el modelo solo puede
 * responder con el esquema de abajo, así que no hay texto libre que parsear.
 * El borrador nunca se guarda solo: el administrador lo revisa antes.
 */
class LectorClaude implements LeeCartas
{
    public function __construct(
        private readonly ?string $apiKey,
        private readonly string $modelo,
        // Solo para los tests: un cliente HTTP con respuestas preparadas.
        private readonly ?ClientInterface $http = null,
    ) {}

    public function disponible(): bool
    {
        return filled($this->apiKey);
    }

    public function leer(string $jpeg, string $moneda): array
    {
        if (!$this->disponible()) {
            throw new CartaNoLeida('La lectura de cartas no está configurada.', gastoTokens: false);
        }

        // Una carta larga con pensamiento adaptativo tarda; el reintento del
        // SDK (2 por defecto) se queda como está.
        $cliente = new Client(
            apiKey: $this->apiKey,
            requestOptions: ['transporter' => $this->http ?? new GuzzleClient(['timeout' => 150.0])],
        );

        try {
            $mensaje = $cliente->beta->messages->create(
                model: $this->modelo,
                maxTokens: 16000,
                messages: [[
                    'role'    => 'user',
                    'content' => [
                        [
                            'type'   => 'image',
                            'source' => [
                                'type'       => 'base64',
                                'media_type' => 'image/jpeg',
                                'data'       => base64_encode($jpeg),
                            ],
                        ],
                        ['type' => 'text', 'text' => $this->instrucciones($moneda)],
                    ],
                ]],
                outputConfig: [
                    'effort' => 'medium',
                    'format' => ['type' => 'json_schema', 'schema' => self::ESQUEMA],
                ],
                // Si el modelo declina por política, el servidor reintenta con
                // el modelo de respaldo que corresponda en vez de cortar.
                fallbacks: 'default',
                betas: ['server-side-fallback-2026-07-01'],
            );
        } catch (APIException $e) {
            Log::warning('Carta desde foto: falló la API de Claude', ['error' => $e->getMessage()]);

            throw new CartaNoLeida('No pudimos leer la foto ahora. Prueba en un momento.', gastoTokens: false);
        }

        $entrada = (int) ($mensaje->usage->inputTokens ?? 0);
        $salida  = (int) ($mensaje->usage->outputTokens ?? 0);

        // Solo end_turn trae un JSON completo y válido: una negativa, un
        // esquema que no se cumplió o una salida cortada se descartan.
        if ($mensaje->stopReason !== 'end_turn') {
            Log::info('Carta desde foto: respuesta descartada', ['stop_reason' => $mensaje->stopReason]);

            throw new CartaNoLeida('No pudimos leer esa foto. Prueba con otra más nítida.', $entrada, $salida);
        }

        $texto = null;
        foreach (array_reverse($mensaje->content) as $bloque) {
            if ($bloque->type === 'text') {
                $texto = $bloque->text;
                break;
            }
        }

        $datos = $texto ? json_decode($texto, true) : null;

        if (!is_array($datos) || !isset($datos['es_carta'], $datos['categorias'])) {
            throw new CartaNoLeida('No pudimos leer esa foto. Prueba con otra más nítida.', $entrada, $salida);
        }

        return [
            'es_carta'       => (bool) $datos['es_carta'],
            'categorias'     => $datos['categorias'],
            'modelo'         => $this->modelo,
            'tokens_entrada' => $entrada,
            'tokens_salida'  => $salida,
        ];
    }

    private function instrucciones(string $moneda): string
    {
        return <<<TXT
        Esta foto debería ser la carta de un restaurante. Pásala a datos para cargarla en su sistema de pedidos.

        - Si la foto no es una carta (o no se lee ningún plato), responde es_carta = false y categorias vacío.
        - Copia los nombres de los platos y de las secciones tal como están escritos, con su ortografía. No inventes platos que no aparecen.
        - Cada sección de la carta (Entradas, Bebidas, Platos fuertes…) es una categoría. Si los platos no tienen sección, ponlos en una categoría llamada «Carta».
        - descripcion es el texto que acompaña al plato en la carta (ingredientes, acompañantes). Si no tiene, null.
        - precio es el valor en {$moneda} como número, sin símbolo ni separadores de miles: «$12.000» es 12000. Si la carta abrevia los miles («12», «12K», «12 mil» cuando el resto ronda esas cifras), devuelve el valor completo. Si un plato no tiene precio legible, null.
        - Si un plato tiene varios tamaños o precios, crea una línea por cada uno con el tamaño en el nombre («Limonada grande»).
        TXT;
    }

    /** Lo único que puede responder el modelo. */
    private const ESQUEMA = [
        'type'                 => 'object',
        'additionalProperties' => false,
        'required'             => ['es_carta', 'categorias'],
        'properties'           => [
            'es_carta'   => ['type' => 'boolean'],
            'categorias' => [
                'type'  => 'array',
                'items' => [
                    'type'                 => 'object',
                    'additionalProperties' => false,
                    'required'             => ['nombre', 'platos'],
                    'properties'           => [
                        'nombre' => ['type' => 'string'],
                        'platos' => [
                            'type'  => 'array',
                            'items' => [
                                'type'                 => 'object',
                                'additionalProperties' => false,
                                'required'             => ['nombre', 'descripcion', 'precio'],
                                'properties'           => [
                                    'nombre'      => ['type' => 'string'],
                                    'descripcion' => ['type' => ['string', 'null']],
                                    'precio'      => ['type' => ['number', 'null']],
                                ],
                            ],
                        ],
                    ],
                ],
            ],
        ],
    ];
}
