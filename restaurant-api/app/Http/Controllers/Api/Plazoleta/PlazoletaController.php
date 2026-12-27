<?php

namespace App\Http\Controllers\Api\Plazoleta;

use App\Http\Controllers\Controller;
use App\Models\FoodCourt;
use App\Services\ImageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Los datos y las reglas de la plazoleta, vistos por su administrador.
 */
class PlazoletaController extends Controller
{
    public function __construct(private readonly ImageService $images) {}

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->payload($this->plazoleta($request)));
    }

    public function update(Request $request): JsonResponse
    {
        $plazoleta = $this->plazoleta($request);

        // currency y timezone no están: los locales los heredaron al darse de
        // alta y cambiarlos aquí descuadraría la suma de la mesa. El slug
        // tampoco: irá impreso en los QR.
        //
        // «sometimes + required» donde la columna no admite null: con nullable,
        // un campo vacío llegaría a la base y daría 500.
        $data = $request->validate([
            'name'        => ['sometimes', 'required', 'string', 'max:150'],
            'address'     => ['nullable', 'string', 'max:255'],
            'city'        => ['nullable', 'string', 'max:100'],
            'country'     => ['sometimes', 'required', 'string', 'max:60'],
            // Sin logo_url ni cover_url: con una URL escrita a mano, la
            // siguiente subida borraría el archivo de otro.
            'logo'        => ['nullable', 'image', 'max:5120'],
            'brand_color' => ['nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'cover'       => ['nullable', 'image', 'max:5120'],
            'remove_logo'  => ['sometimes', 'boolean'],
            'remove_cover' => ['sometimes', 'boolean'],

            'table_code_required' => ['sometimes', 'required', 'boolean'],
            'waiter_confirm'      => ['sometimes', 'required', 'boolean'],
            'staff_cross_orders'  => ['sometimes', 'required', 'boolean'],
        ]);

        $campos = collect($data)->except(['logo', 'cover', 'remove_logo', 'remove_cover'])->all();

        // Mismo orden que en los ajustes de un restaurante: subir, guardar y
        // solo entonces borrar la anterior. Al revés, un fallo al subir dejaría
        // a la plazoleta sin la que ya tenía.
        $reemplazadas = [];

        foreach (['logo' => 'logo_url', 'cover' => 'cover_url'] as $archivo => $columna) {
            if ($request->hasFile($archivo)) {
                $reemplazadas[]   = $plazoleta->{$columna};
                $campos[$columna] = $this->images->store($request->file($archivo), "food-courts/{$plazoleta->id}");
            } elseif ($request->boolean("remove_{$archivo}")) {
                $reemplazadas[]   = $plazoleta->{$columna};
                $campos[$columna] = null;
            }
        }

        $plazoleta->update($campos);

        foreach ($reemplazadas as $anterior) {
            if ($this->esPropia($plazoleta, $anterior)) {
                $this->images->delete($anterior);
            }
        }

        return response()->json($this->payload($plazoleta));
    }

    /**
     * Cambiar el código: corta las altas con el viejo. Los locales que ya
     * entraron siguen dentro.
     */
    public function regenerarCodigo(Request $request): JsonResponse
    {
        $plazoleta = $this->plazoleta($request);
        $plazoleta->update(['join_code' => FoodCourt::nuevoCodigo()]);

        return response()->json(['join_code' => $plazoleta->join_code]);
    }

    /** Solo se borra lo que está en la carpeta de esta plazoleta. */
    private function esPropia(FoodCourt $plazoleta, ?string $url): bool
    {
        return $url !== null
            && str_contains($url, "/storage/food-courts/{$plazoleta->id}/")
            && !str_contains($url, '..');
    }

    private function plazoleta(Request $request): FoodCourt
    {
        return FoodCourt::findOrFail($request->input('food_court_id'));
    }

    private function payload(FoodCourt $plazoleta): array
    {
        return $plazoleta->only([
            'id', 'name', 'slug', 'join_code', 'currency', 'timezone', 'logo_url',
            'brand_color', 'cover_url', 'address', 'city', 'country',
            'table_code_required', 'waiter_confirm', 'staff_cross_orders',
        ]);
    }
}
