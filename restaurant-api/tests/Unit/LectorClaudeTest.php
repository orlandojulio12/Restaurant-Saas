<?php

namespace Tests\Unit;

use App\Services\Carta\CartaNoLeida;
use App\Services\Carta\LectorClaude;
use GuzzleHttp\Client;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Tests\TestCase;

/** Lo que el lector manda a Anthropic y cómo lee la respuesta, sin red. */
class LectorClaudeTest extends TestCase
{
    private array $enviadas = [];

    private function lector(array $respuestas): LectorClaude
    {
        $pila = HandlerStack::create(new MockHandler($respuestas));
        $pila->push(Middleware::history($this->enviadas));

        return new LectorClaude('sk-ant-prueba', 'claude-opus-5-6', new Client(['handler' => $pila]));
    }

    private function mensaje(string $stop, string $texto): Response
    {
        return new Response(200, ['Content-Type' => 'application/json'], json_encode([
            'id' => 'msg_1', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-opus-5-6',
            'content' => [['type' => 'text', 'text' => $texto]],
            'stop_reason' => $stop, 'stop_sequence' => null,
            'usage' => ['input_tokens' => 1700, 'output_tokens' => 900],
        ]));
    }

    public function test_manda_la_foto_con_el_esquema_y_lee_el_borrador(): void
    {
        $json = json_encode(['es_carta' => true, 'categorias' => [
            ['nombre' => 'Sopas', 'platos' => [['nombre' => 'Ajiaco', 'descripcion' => null, 'precio' => 18000]]],
        ]]);

        $leido = $this->lector([$this->mensaje('end_turn', $json)])->leer('jpeg-falso', 'COP');

        $this->assertSame('Ajiaco', $leido['categorias'][0]['platos'][0]['nombre']);
        $this->assertSame(1700, $leido['tokens_entrada']);
        $this->assertSame(900, $leido['tokens_salida']);

        $peticion = $this->enviadas[0]['request'];
        $cuerpo   = json_decode((string) $peticion->getBody(), true);

        $this->assertSame('claude-opus-5-6', $cuerpo['model']);
        $this->assertSame('default', $cuerpo['fallbacks']);
        $this->assertSame('json_schema', $cuerpo['output_config']['format']['type']);
        $this->assertSame('medium', $cuerpo['output_config']['effort']);
        $this->assertSame(base64_encode('jpeg-falso'), $cuerpo['messages'][0]['content'][0]['source']['data']);
        $this->assertStringContainsString('COP', $cuerpo['messages'][0]['content'][1]['text']);
        $this->assertStringContainsString('server-side-fallback-2026-07-01', $peticion->getHeaderLine('anthropic-beta'));
        $this->assertArrayNotHasKey('thinking', $cuerpo);
    }

    public function test_una_negativa_o_un_esquema_fallido_se_descartan_y_cuentan_los_tokens(): void
    {
        foreach (['refusal', 'schema_enforcement_failed', 'max_tokens'] as $stop) {
            try {
                $this->lector([$this->mensaje($stop, '{"es_carta": tr')])->leer('x', 'COP');
                $this->fail("No descartó {$stop}");
            } catch (CartaNoLeida $e) {
                $this->assertTrue($e->gastoTokens);
                $this->assertSame(900, $e->tokensSalida);
            }
        }
    }

    public function test_un_error_de_la_api_no_cuenta_como_lectura(): void
    {
        $error = new Response(400, ['Content-Type' => 'application/json'], json_encode([
            'type' => 'error', 'error' => ['type' => 'invalid_request_error', 'message' => 'mal'],
        ]));

        try {
            $this->lector([$error])->leer('x', 'COP');
            $this->fail('No lanzó');
        } catch (CartaNoLeida $e) {
            $this->assertFalse($e->gastoTokens);
        }
    }

    public function test_sin_clave_no_esta_disponible(): void
    {
        $this->assertFalse((new LectorClaude(null, 'claude-opus-5-6'))->disponible());
        $this->assertFalse((new LectorClaude('', 'claude-opus-5-6'))->disponible());
    }
}
