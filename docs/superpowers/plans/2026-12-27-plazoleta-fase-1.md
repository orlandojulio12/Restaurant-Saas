# Plazoleta — Fase 1: estructura, administrador y alta de locales — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un administrador de lote pueda registrar su plazoleta, crear sus mesas con QR, ver y sacar locales, y que un local pueda registrarse dentro de la plazoleta con su código, sin que un restaurante suelto note ningún cambio.

**Architecture:** La plazoleta (`food_courts`) es una capa nueva encima de restaurantes normales: un local de plazoleta es una fila de `restaurants` con `food_court_id`. Las mesas pueden ser de un restaurante o de una plazoleta (exactamente uno de los dos). El administrador del lote es un modelo aparte (`FoodCourtAdmin`) con tokens Sanctum propios y su propio grupo de rutas, y el grupo protegido existente rechaza su token.

**Tech Stack:** Laravel 12, Sanctum, PHPUnit (SQLite en memoria); React 19, TypeScript, TanStack Query, react-router.

**Spec:** `docs/superpowers/specs/2026-12-27-plazoleta-design.md` — fases 2 a 4 tendrán su propio plan, escrito cuando esta fase esté en `main`, porque dependen de las interfaces reales que deja esta.

## Antes de empezar (lo hace el dueño del proyecto)

1. El PR #1 (`codigo-mesa`) está mergeado en `main`.
2. El rediseño visual está commiteado y mergeado en `main` (trae `features/auth/Registro.tsx` y la ruta `/registro`, que la Tarea 7 modifica).
3. La rama `plazoleta` se rebasa sobre ese `main`. Sin los puntos 2 y 3, las Tareas 1-5 (solo backend) se pueden hacer igual; las Tareas 6-7 no.

## Global Constraints

- Un restaurante suelto (`food_court_id` nulo) se comporta exactamente igual que hoy. Los 336 tests existentes siguen en verde sin modificarlos, salvo donde una tarea lo diga explícitamente.
- Cada pedido sigue siendo de un solo local; `orders.restaurant_id` no cambia de significado.
- El `restaurant_id` nunca viaja en la petición; el `food_court_id` tampoco: se deducen del token.
- El administrador del lote **no ve dinero ni pedidos** de los locales.
- Un restaurante suelto existente no puede unirse a una plazoleta; el código solo sirve al registrar un local nuevo.
- Moneda y zona horaria de un local de plazoleta = las de la plazoleta; las que mande el registro se ignoran.
- Una mesa tiene exactamente uno de `restaurant_id` / `food_court_id`.
- Cada `throttle:` público lleva su propio prefijo.
- Textos de la interfaz en español, trato de ustedes en lo público y de tú en el panel (como el resto).
- Al cambiar una respuesta de la API, se actualiza `restaurant-front/src/api/tipos.ts` a mano.
- Comentarios en español explicando el porqué, al estilo del código existente.
- Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Token del administrador del lote contra rutas del panel de restaurantes (`/api/tables/{id}` de una mesa de su plazoleta): debe dar 403, no colarse porque `null === null` — test en Tarea 2.
2. Código de plazoleta regenerado: el viejo deja de servir para registrarse, y los locales ya unidos siguen dentro — test en Tarea 5.
3. Sacar un local con pedidos activos en mesas de la plazoleta: 409 y el local sigue dentro — test en Tarea 5.
4. Registro de local con moneda/zona distintas a la plazoleta: se ignoran y hereda las de la plazoleta — test en Tarea 4.
5. Mesero de un local de **otra** plazoleta (o de un restaurante suelto) operando una mesa de esta plazoleta: 403 — test en Tarea 2.

---

### Task 1: Modelo de datos de la plazoleta

**Files:**
- Create: `restaurant-api/database/migrations/2026_12_27_120000_create_food_courts_table.php`
- Create: `restaurant-api/database/migrations/2026_12_27_120100_create_food_court_admins_table.php`
- Create: `restaurant-api/database/migrations/2026_12_27_120200_add_food_court_to_restaurants_and_tables.php`
- Create: `restaurant-api/app/Models/FoodCourt.php`
- Create: `restaurant-api/app/Models/FoodCourtAdmin.php`
- Modify: `restaurant-api/app/Models/Restaurant.php`, `restaurant-api/app/Models/RestaurantTable.php`
- Test: `restaurant-api/tests/Feature/PlazoletaModeloTest.php`

**Interfaces:**
- Produces:
  - Tabla `food_courts`: `id`, `name` string(150), `slug` string(150) único, `join_code` string(20) único, `logo_url` string(500) null, `brand_color` string(7) null, `cover_url` string(500) null, `address` string(255) null, `city` string(100) null, `country` string(60) default `'CO'`, `currency` string(10) default `'COP'`, `timezone` string(50) default `'America/Bogota'`, `table_code_required` bool default true, `waiter_confirm` bool default true, `staff_cross_orders` bool default true, `is_active` bool default true, timestamps.
  - Tabla `food_court_admins`: `id`, `food_court_id` FK cascade, `name` string(100), `email` string(150) único global, `password`, `is_active` bool default true, `last_login_at` null, timestamps.
  - `restaurants.food_court_id` FK nullable `nullOnDelete`.
  - `tables.restaurant_id` pasa a nullable; `tables.food_court_id` FK nullable cascade; `unique(food_court_id, number)`.
  - `FoodCourt` con `restaurants(): HasMany`, `tables(): HasMany` (a `RestaurantTable`), `admins(): HasMany`, casts bool de los tres ajustes, y `static function nuevoCodigo(): string`.
  - `FoodCourtAdmin extends Authenticatable` con `HasApiTokens`, `foodCourt(): BelongsTo`, `password` cast `hashed`, `hidden` password.
  - `Restaurant::foodCourt(): BelongsTo`, `Restaurant::esDePlazoleta(): bool`.
  - `RestaurantTable::foodCourt(): BelongsTo`, `RestaurantTable::esDePlazoleta(): bool`, y un hook `saving` que lanza `\LogicException` si no tiene exactamente uno de `restaurant_id` / `food_court_id`.

- [ ] **Step 1: Escribir los tests que fallan**

```php
public function test_una_mesa_de_plazoleta_no_tiene_restaurante(): void
{
    $plazoleta = $this->plazoleta();
    $mesa = RestaurantTable::create([
        'food_court_id' => $plazoleta->id, 'number' => '5', 'qr_code' => (string) Str::uuid(),
    ]);
    $this->assertTrue($mesa->esDePlazoleta());
    $this->assertNull($mesa->restaurant_id);
    $this->assertTrue($plazoleta->tables->contains($mesa));
}

public function test_una_mesa_sin_dueno_no_se_guarda(): void
{
    $this->expectException(\LogicException::class);
    RestaurantTable::create(['number' => '1', 'qr_code' => (string) Str::uuid()]);
}

public function test_una_mesa_con_dos_duenos_no_se_guarda(): void
{
    $this->expectException(\LogicException::class);
    RestaurantTable::create([
        'restaurant_id' => $this->restaurante()->id, 'food_court_id' => $this->plazoleta()->id,
        'number' => '1', 'qr_code' => (string) Str::uuid(),
    ]);
}

public function test_el_numero_de_mesa_es_unico_por_plazoleta(): void
{
    // Mismo número en la misma plazoleta → QueryException; en otra plazoleta → se guarda.
}

public function test_el_codigo_de_plazoleta_es_unico_y_legible(): void
{
    $codigo = FoodCourt::nuevoCodigo();
    $this->assertMatchesRegularExpression('/^[A-Z]{4}-\d{4}$/', $codigo);
}

public function test_un_restaurante_suelto_no_es_de_plazoleta(): void
{
    $this->assertFalse($this->restaurante()->esDePlazoleta());
}
```

`plazoleta()` y `restaurante()` son helpers del test que crean un `Plan` y las filas mínimas.

- [ ] **Step 2: Correr y ver que fallan**

Run: `php artisan test --filter=PlazoletaModeloTest`
Expected: FAIL (tabla `food_courts` no existe).

- [ ] **Step 3: Migraciones y modelos**

`nuevoCodigo()`: 4 letras mayúsculas sin I ni O (para no confundirse con 1 y 0) + guion + 4 cifras, reintentando hasta que no exista en `food_courts.join_code`. Cambiar `restaurant_id` a nullable con `->change()` (Laravel 12 lo soporta en SQLite y MySQL sin doctrine/dbal). Agregar `food_court_id` a `$fillable` de `Restaurant` y `RestaurantTable`.

- [ ] **Step 4: Correr los tests y la suite completa**

Run: `php artisan test --filter=PlazoletaModeloTest` → PASS
Run: `php artisan test` → todo en verde (336 + los nuevos).

- [ ] **Step 5: Commit**

```bash
git add restaurant-api/database/migrations restaurant-api/app/Models restaurant-api/tests/Feature/PlazoletaModeloTest.php
git commit -m "La plazoleta y sus mesas existen en la base"
```

---

### Task 2: Aislamiento y la regla única de mesa

**Files:**
- Create: `restaurant-api/app/Http/Middleware/FoodCourtScope.php`
- Modify: `restaurant-api/app/Http/Middleware/RestaurantScope.php`
- Modify: `restaurant-api/bootstrap/app.php` (alias `food_court.scope`)
- Modify: `restaurant-api/app/Models/User.php`
- Modify: `restaurant-api/app/Http/Controllers/Api/TableController.php`
- Test: `restaurant-api/tests/Feature/PlazoletaAislamientoTest.php`

**Interfaces:**
- Consumes: Task 1 (`FoodCourtAdmin`, `RestaurantTable::esDePlazoleta()`, `Restaurant::food_court_id`).
- Produces:
  - `RestaurantScope`: si `$request->user()` no es `App\Models\User`, responde 403 `{"message": "Esta sesión no es de un restaurante."}`.
  - `FoodCourtScope` (alias `food_court.scope`): exige un `FoodCourtAdmin` activo (403 si no), y hace `$request->merge(['food_court_id' => $admin->food_court_id])`.
  - `User::puedeAtenderMesa(RestaurantTable $mesa): bool` — true si la mesa es de su restaurante, o si la mesa es de una plazoleta y `$this->restaurant->food_court_id === $mesa->food_court_id` (ambos no nulos). No mira el rol: el rol lo siguen filtrando las rutas.
  - `TableController`: los `abort_if($table->restaurant_id !== ...)` de `show`, `attend`, `resetCode`, `activeOrders` pasan a `abort_unless($request->user()->puedeAtenderMesa($table), 403)`. `update` y `destroy` exigen que la mesa sea **de su restaurante** (las de plazoleta las edita el administrador del lote): `abort_if($table->restaurant_id === null || $table->restaurant_id !== $request->input('restaurant_id'), 403)`.
  - `TableController@store`: si el restaurante es de plazoleta, 422 `{"message": "Las mesas de este local son de la plazoleta."}` antes de validar nada.

- [ ] **Step 1: Escribir los tests que fallan**

```php
public function test_el_token_del_administrador_no_entra_al_panel_de_restaurantes(): void
{
    Sanctum::actingAs($this->adminDeLote);
    $this->getJson("/api/tables/{$this->mesaDePlazoleta->id}")->assertForbidden();
    $this->getJson('/api/orders')->assertForbidden();
}

public function test_un_mesero_de_la_plazoleta_ve_una_mesa_de_la_plazoleta(): void
{
    Sanctum::actingAs($this->meseroDeLocalA);
    $this->getJson("/api/tables/{$this->mesaDePlazoleta->id}")->assertOk();
}

public function test_un_mesero_de_otra_plazoleta_no_ve_la_mesa(): void
{
    Sanctum::actingAs($this->meseroDeOtraPlazoleta);
    $this->getJson("/api/tables/{$this->mesaDePlazoleta->id}")->assertForbidden();
}

public function test_un_mesero_de_restaurante_suelto_no_ve_la_mesa(): void
{
    Sanctum::actingAs($this->meseroSuelto);
    $this->getJson("/api/tables/{$this->mesaDePlazoleta->id}")->assertForbidden();
}

public function test_un_local_no_edita_ni_borra_mesas_de_la_plazoleta(): void
{
    Sanctum::actingAs($this->adminDeLocalA);
    $this->putJson("/api/tables/{$this->mesaDePlazoleta->id}", ['capacity' => 8])->assertForbidden();
    $this->deleteJson("/api/tables/{$this->mesaDePlazoleta->id}")->assertForbidden();
}

public function test_un_local_de_plazoleta_no_crea_mesas_propias(): void
{
    Sanctum::actingAs($this->adminDeLocalA);
    $this->postJson('/api/tables', ['number' => '1'])
        ->assertStatus(422)
        ->assertJsonPath('message', 'Las mesas de este local son de la plazoleta.');
}

public function test_un_restaurante_suelto_sigue_creando_mesas(): void
{
    Sanctum::actingAs($this->adminSuelto);
    $this->postJson('/api/tables', ['number' => '1'])->assertCreated();
}
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `php artisan test --filter=PlazoletaAislamientoTest`
Expected: FAIL (el administrador recibe 200 en `/api/tables/{id}`).

- [ ] **Step 3: Implementar middleware, regla y cambios en `TableController`**

- [ ] **Step 4: Correr los tests y la suite completa**

Run: `php artisan test` → todo en verde.

- [ ] **Step 5: Commit**

```bash
git commit -m "Cada sesion entra solo por su puerta"
```

---

### Task 3: Registro y sesión del administrador del lote

**Files:**
- Create: `restaurant-api/app/Http/Controllers/Api/Plazoleta/AuthController.php`
- Modify: `restaurant-api/routes/api.php`
- Test: `restaurant-api/tests/Feature/PlazoletaAuthTest.php`

**Interfaces:**
- Consumes: Task 1, Task 2 (`food_court.scope`).
- Produces rutas:
  - `POST /api/auth/plazoleta/register` — `throttle:3,60,registro-plazoleta`. Body: `food_court_name` (req, max 150), `slug` (nullable, alpha_dash, único en `food_courts`), `address`, `city`, `country`, `currency`, `timezone` (nullable, como el registro de restaurante), `admin_name` (req), `email` (req, único en `food_court_admins`), `password` (req, min 8, confirmed). Crea plazoleta (slug derivado del nombre si no viene, mismo criterio que `AuthController::slugDisponible` pero contra `food_courts`), `join_code = FoodCourt::nuevoCodigo()`, el admin, y responde 201 con la sesión.
  - `POST /api/auth/plazoleta/login` — `throttle:5,1,login-plazoleta`. 401 `Credenciales incorrectas.`, 403 si `is_active` false.
  - Grupo `auth:sanctum` + `food_court.scope`, prefijo `/api/plazoleta`: `GET /me`, `POST /logout`.
  - Forma de la sesión (la usan register, login y me):
    ```json
    {
      "token": "…",
      "admin": {"id": 1, "name": "…", "email": "…"},
      "food_court": {"id": 1, "name": "…", "slug": "…", "join_code": "LOTE-4821",
                     "currency": "COP", "timezone": "America/Bogota", "logo_url": null}
    }
    ```
    `token` solo en register y login.

- [ ] **Step 1: Escribir los tests que fallan**

```php
public function test_registra_plazoleta_y_administrador_y_devuelve_token(): void
{
    $r = $this->alta()->assertCreated();
    $this->assertNotEmpty($r->json('token'));
    $this->assertSame('El Lote', $r->json('food_court.name'));
    $this->assertMatchesRegularExpression('/^[A-Z]{4}-\d{4}$/', $r->json('food_court.join_code'));
    $this->assertArrayNotHasKey('password', $r->json('admin'));
}

public function test_el_token_sirve_para_me_y_no_para_el_panel(): void
{
    $token = $this->alta()->json('token');
    $this->withToken($token)->getJson('/api/plazoleta/me')->assertOk()
        ->assertJsonPath('admin.email', 'admin@ellote.co');
    $this->withToken($token)->getJson('/api/auth/me')->assertForbidden();
}

public function test_un_token_de_restaurante_no_entra_a_la_plazoleta(): void
{
    Sanctum::actingAs($this->usuarioDeRestaurante());
    $this->getJson('/api/plazoleta/me')->assertForbidden();
}

public function test_correo_repetido_da_422(): void { /* dos altas con el mismo email → la segunda 422 en `email` */ }

public function test_login_con_contrasena_mala_da_401(): void { /* … */ }

public function test_administrador_desactivado_no_entra(): void { /* login → 403 */ }
```

- [ ] **Step 2: Correr y ver que fallan** — `php artisan test --filter=PlazoletaAuthTest` → FAIL (404).

- [ ] **Step 3: Implementar controlador y rutas**

- [ ] **Step 4: Suite completa** — `php artisan test` → verde.

- [ ] **Step 5: Commit** — `git commit -m "El lote tiene su propio administrador"`

---

### Task 4: Registrar un local con el código de la plazoleta

**Files:**
- Modify: `restaurant-api/app/Http/Controllers/Api/AuthController.php`
- Modify: `restaurant-api/routes/api.php` (cupo de `/auth/register` a `throttle:10,60,registro`)
- Test: `restaurant-api/tests/Feature/RegistroLocalPlazoletaTest.php`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `POST /api/auth/register` acepta `food_court_code` (nullable, string, max 20). Se compara sin distinguir mayúsculas y quitando espacios. Si no corresponde a una plazoleta activa: 422 con error en `food_court_code`: `"Ese código de plazoleta no existe."`.
  - Con código válido: el restaurante se crea con `food_court_id`, `currency` y `timezone` de la plazoleta (ignorando las del body) y el ajuste `mode = tables`.
  - La sesión (`AuthController::sesion`) agrega `restaurant.food_court`: `{"id", "name", "slug"}` o `null`.
  - El cupo pasa de `3,60` a `10,60`: varios locales del mismo lote se registran el mismo día desde el mismo wifi. **Este es el único cambio a un comportamiento existente**; si `RegisterControllerTest` tiene un test que dependa de `3`, se ajusta a `10` en el mismo commit.

- [ ] **Step 1: Escribir los tests que fallan**

```php
public function test_con_codigo_el_local_nace_dentro_de_la_plazoleta(): void
{
    $r = $this->alta(['food_court_code' => 'LOTE-4821'])->assertCreated();
    $this->assertSame($this->plazoleta->id, Restaurant::find($r->json('restaurant.id'))->food_court_id);
    $this->assertSame('El Lote', $r->json('restaurant.food_court.name'));
}

public function test_el_codigo_no_distingue_mayusculas_ni_espacios(): void
{
    $this->alta(['food_court_code' => ' lote-4821 '])->assertCreated();
}

public function test_hereda_moneda_y_zona_de_la_plazoleta(): void
{
    // plazoleta en COP / America/Bogota; body con currency USD y timezone America/New_York
    $r = $this->alta(['food_court_code' => 'LOTE-4821', 'currency' => 'USD', 'timezone' => 'America/New_York']);
    $this->assertSame('COP', $r->json('restaurant.currency'));
    $this->assertSame('America/Bogota', $r->json('restaurant.timezone'));
}

public function test_codigo_inexistente_da_422_y_no_crea_nada(): void
{
    $this->alta(['food_court_code' => 'NADA-0000'])
        ->assertStatus(422)->assertJsonValidationErrors('food_court_code');
    $this->assertSame(0, Restaurant::count());
}

public function test_codigo_de_plazoleta_inactiva_da_422(): void { /* … */ }

public function test_sin_codigo_todo_sigue_igual(): void
{
    $r = $this->alta()->assertCreated();
    $this->assertNull($r->json('restaurant.food_court'));
}
```

- [ ] **Step 2: Correr y ver que fallan** — FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Suite completa** — verde.
- [ ] **Step 5: Commit** — `git commit -m "Un local se registra dentro de la plazoleta con su codigo"`

---

### Task 5: Panel del lote en la API — ajustes, código, locales y mesas

**Files:**
- Create: `restaurant-api/app/Http/Controllers/Api/Plazoleta/PlazoletaController.php`
- Create: `restaurant-api/app/Http/Controllers/Api/Plazoleta/LocalController.php`
- Create: `restaurant-api/app/Http/Controllers/Api/Plazoleta/MesaController.php`
- Modify: `restaurant-api/routes/api.php`
- Test: `restaurant-api/tests/Feature/PanelPlazoletaTest.php`

**Interfaces:**
- Consumes: Tasks 1-3 (`food_court.scope` deja `food_court_id` en la petición).
- Produces, todas en el grupo `/api/plazoleta` de la Tarea 3:
  - `GET /` — datos de la plazoleta: los de la sesión más `brand_color`, `cover_url`, `address`, `city`, `country`, `table_code_required`, `waiter_confirm`, `staff_cross_orders`.
  - `PUT /` — mismos campos editables, con la validación del `SettingsController` (logo/cover como archivo vía `ImageService::store($file, "food-courts/{id}")`, mismo orden subir-guardar-borrar; `brand_color` regex `^#[0-9a-fA-F]{6}$`). `currency` y `timezone` **no** se editan aquí: los locales ya heredaron.
  - `POST /codigo` — `join_code = FoodCourt::nuevoCodigo()`; responde `{"join_code": "…"}`.
  - `GET /locales` — `[{id, name, slug, logo_url, brand_color, is_active, created_at}]`. **Nada de ventas, pedidos ni caja.**
  - `DELETE /locales/{restaurant}` — 404 si el local no es de esta plazoleta. 409 `{"message": "Ese local tiene pedidos abiertos en mesas de la plazoleta."}` si tiene pedidos en `Order::ACTIVOS` con `table_id` de mesas de esta plazoleta. Si no: `food_court_id = null`, 204.
  - `GET /mesas`, `POST /mesas`, `PUT /mesas/{mesa}`, `DELETE /mesas/{mesa}` — CRUD de mesas con `food_court_id`. `number` string(20) único por plazoleta; `capacity` int ≥1; `status` como hoy. `qr_code` = UUID al crear. Respuesta por mesa: `{id, number, capacity, status, qr_code}`. 404 si la mesa no es de esta plazoleta. `DELETE` da 409 si la mesa tiene pedidos activos. Sin límite de plan (la plazoleta no tiene plan en esta fase).

- [ ] **Step 1: Escribir los tests que fallan**

```php
public function test_regenerar_el_codigo_invalida_el_viejo_y_no_saca_a_nadie(): void
{
    $viejo = $this->plazoleta->join_code;
    $nuevo = $this->comoAdmin()->postJson('/api/plazoleta/codigo')->assertOk()->json('join_code');
    $this->assertNotSame($viejo, $nuevo);
    $this->registrarLocal($viejo)->assertStatus(422);
    $this->registrarLocal($nuevo)->assertCreated();
    $this->assertSame($this->plazoleta->id, $this->localA->fresh()->food_court_id);
}

public function test_la_lista_de_locales_no_trae_dinero(): void
{
    $local = $this->comoAdmin()->getJson('/api/plazoleta/locales')->assertOk()->json('0');
    $this->assertEqualsCanonicalizing(
        ['id', 'name', 'slug', 'logo_url', 'brand_color', 'is_active', 'created_at'],
        array_keys($local)
    );
}

public function test_sacar_un_local_con_pedidos_abiertos_da_409(): void
{
    // pedido 'pending' del localA en una mesa de la plazoleta
    $this->comoAdmin()->deleteJson("/api/plazoleta/locales/{$this->localA->id}")->assertStatus(409);
    $this->assertSame($this->plazoleta->id, $this->localA->fresh()->food_court_id);
}

public function test_sacar_un_local_sin_pedidos_lo_deja_suelto(): void
{
    $this->comoAdmin()->deleteJson("/api/plazoleta/locales/{$this->localA->id}")->assertNoContent();
    $this->assertNull($this->localA->fresh()->food_court_id);
}

public function test_no_saca_locales_de_otra_plazoleta(): void { /* → 404 */ }

public function test_crea_mesa_con_qr_y_numero_unico_por_plazoleta(): void
{
    $this->comoAdmin()->postJson('/api/plazoleta/mesas', ['number' => '5'])
        ->assertCreated()->assertJsonStructure(['id', 'number', 'capacity', 'status', 'qr_code']);
    $this->comoAdmin()->postJson('/api/plazoleta/mesas', ['number' => '5'])->assertStatus(422);
}

public function test_no_toca_mesas_de_otra_plazoleta(): void { /* PUT y DELETE → 404 */ }

public function test_no_borra_una_mesa_con_pedidos_abiertos(): void { /* → 409 */ }

public function test_actualiza_los_ajustes_de_la_plazoleta(): void
{
    $this->comoAdmin()->putJson('/api/plazoleta', ['staff_cross_orders' => false, 'brand_color' => '#AA3300'])
        ->assertOk()->assertJsonPath('staff_cross_orders', false);
}
```

- [ ] **Step 2: Correr y ver que fallan** — FAIL (404).
- [ ] **Step 3: Implementar los tres controladores y las rutas.**
- [ ] **Step 4: Suite completa** — verde.
- [ ] **Step 5: Commit** — `git commit -m "El lote maneja sus mesas, su codigo y sus locales"`

---

### Task 6: Panel del lote en el frontend

**Files:**
- Create: `restaurant-front/src/features/plazoleta/clientePlazoleta.ts`
- Create: `restaurant-front/src/features/plazoleta/SesionPlazoleta.tsx`
- Create: `restaurant-front/src/features/plazoleta/EntrarPlazoleta.tsx`
- Create: `restaurant-front/src/features/plazoleta/RegistroPlazoleta.tsx`
- Create: `restaurant-front/src/features/plazoleta/LayoutPlazoleta.tsx`
- Create: `restaurant-front/src/features/plazoleta/Locales.tsx`
- Create: `restaurant-front/src/features/plazoleta/MesasPlazoleta.tsx`
- Create: `restaurant-front/src/features/plazoleta/AjustesPlazoleta.tsx`
- Modify: `restaurant-front/src/api/tipos.ts`, `restaurant-front/src/App.tsx`
- Modify (reutilizar): `restaurant-front/src/features/ajustes/QrImprimibles.tsx`

**Interfaces:**
- Consumes: rutas de las Tareas 3 y 5.
- Produces:
  - Tipos en `tipos.ts`: `Plazoleta`, `AdminPlazoleta`, `SesionPlazoletaApi`, `LocalDePlazoleta`, `MesaDePlazoleta`; y `food_court: {id, name, slug} | null` dentro del restaurante de la sesión del panel.
  - `clientePlazoleta.ts`: instancia axios propia con `baseURL: '/api'` y token en `localStorage['rd_plazoleta_token']`, **separado** de `rd_token`, para que una misma persona pueda tener abiertas las dos sesiones sin pisarse.
  - Rutas: `/plazoleta/entrar`, `/plazoleta/registro` (solo invitados de plazoleta), y bajo `LayoutPlazoleta` protegido: `/plazoleta` (Locales), `/plazoleta/mesas`, `/plazoleta/mesas/qr`, `/plazoleta/ajustes`.
  - **Locales:** muestra el código grande con botón "Copiar" y "Cambiar código" (con `confirm()`: "El código actual dejará de servir para registrar locales nuevos."), y un enlace para compartir: `${origin}/registro?codigo=${join_code}`. Lista de locales con "Sacar de la plazoleta" (confirm), mostrando el mensaje del 409 si llega.
  - **Mesas:** CRUD como `PanelMesas.tsx`, y "Imprimir QR" que reutiliza `QrImprimibles` con URL `${origin}/p/${slug}?mesa=${qr_code}`. Parametrizar `QrImprimibles` por props (`mesas`, `construirUrl`, `titulo`) en vez de duplicarlo; el uso actual en `/ajustes/qr` no cambia de comportamiento.
  - **Ajustes:** nombre, dirección, marca (logo, portada, color) y los tres interruptores con estas etiquetas: "Pedir código de mesa", "El mesero confirma los pedidos del QR", "Los meseros toman pedidos de cualquier local".
  - Visual: los componentes de `components/ui.tsx` y el sistema visual del rediseño. La ruta `/p/:slug` todavía no existe (fase 2); los QR ya la usan.

- [ ] **Step 1: Tipos y cliente** — escribir tipos y `clientePlazoleta.ts`.
- [ ] **Step 2: Sesión, entrar y registro.**
- [ ] **Step 3: Layout, Locales, Mesas, Ajustes, QR.**
- [ ] **Step 4: Verificar** — `npm run build` sin errores nuevos y `npm run lint` sin avisos en archivos nuevos. Luego, con el backend de prueba (SQLite), en el navegador: registrar una plazoleta, ver el código, crear la mesa 5, abrir la hoja de QR y confirmar que el enlace es `/p/{slug}?mesa=…`, cambiar el código, cerrar sesión y volver a entrar.
- [ ] **Step 5: Commit** — `git commit -m "El panel del lote"`

---

### Task 7: El local que es de plazoleta, en el panel

**Files:**
- Modify: `restaurant-front/src/features/auth/Registro.tsx`
- Modify: `restaurant-front/src/features/ajustes/Ajustes.tsx`, `restaurant-front/src/features/ajustes/PanelLocal.tsx`
- Modify: `restaurant-front/src/features/mesas/Mesas.tsx`
- Modify: `CLAUDE.md`, `restaurant-api/CLAUDE.md`, `restaurant-front/CLAUDE.md`

**Interfaces:**
- Consumes: Task 4 (`food_court_code`, `restaurant.food_court` en la sesión), Task 6 (tipos).
- Produces:
  - **Registro:** campo opcional "Código de plazoleta" (placeholder `LOTE-4821`), prellenado desde `?codigo=`. Con código, se esconden moneda y zona horaria y se muestra "Moneda y horario los pone la plazoleta.". El error 422 de `food_court_code` se muestra bajo el campo.
  - **Ajustes de un local de plazoleta:** sin la pestaña de mesas ni los interruptores "Pedir código de mesa" y "El mesero confirma los pedidos del QR" (los manda la plazoleta). Un aviso: "Este local es parte de {food_court.name}. Las mesas y los QR los maneja la plazoleta.".
  - **Mesas de un local de plazoleta:** en esta fase, estado vacío con el texto "Las mesas son de {food_court.name}. La sala compartida llega pronto." (la fase 3 lo reemplaza por la sala).
  - Un restaurante suelto no ve ninguno de estos cambios.
  - **Docs:** sección *La plazoleta* en `CLAUDE.md` raíz (qué es, que un local de plazoleta es un restaurante con `food_court_id`, que el administrador es otro modelo con otro token y por qué `restaurant.scope` rechaza ese token); en `restaurant-api/CLAUDE.md` las rutas nuevas, los dos middleware y `User::puedeAtenderMesa`; en `restaurant-front/CLAUDE.md` la carpeta `features/plazoleta` y el token aparte. Actualizar el conteo de tests.

- [ ] **Step 1: Registro con código.**
- [ ] **Step 2: Ajustes y Mesas del local de plazoleta.**
- [ ] **Step 3: Docs.**
- [ ] **Step 4: Verificar** — `npm run build`, `php artisan test`. En el navegador: con el enlace de invitación de la Tarea 6, registrar un local; confirmar que aparece en la lista del lote, que sus Ajustes no muestran mesas y que su Mesas muestra el aviso. Entrar con un restaurante suelto sembrado (`admin@test.com`) y confirmar que todo se ve como antes.
- [ ] **Step 5: Commit** — `git commit -m "El local sabe que es de una plazoleta"`
