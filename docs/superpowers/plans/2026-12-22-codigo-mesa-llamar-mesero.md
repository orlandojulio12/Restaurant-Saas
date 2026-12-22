# Código de mesa, llamar al mesero y pedir la cuenta — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El primer comensal abre la mesa y recibe un código de 4 cifras que los demás necesitan para pedir; el comensal puede llamar al mesero o pedir la cuenta, y el panel de mesas muestra esos avisos en tiempo real.

**Architecture:** Estado nuevo en la tabla `tables` (código de sesión + aviso pendiente), encapsulado en un servicio `MesaSesion` que usan las rutas públicas (`MenuController`, `OrderController::storeFromQr`) y el panel (`TableController`, `PaymentController`). El aviso viaja por el evento existente `TableStatusUpdated`; el panel lo escucha y refresca la consulta `['mesas']`.

**Tech Stack:** Laravel 12 (PHPUnit, RateLimiter, Reverb), React 19 + TanStack Query + Laravel Echo.

**Spec:** `docs/superpowers/specs/2026-12-22-codigo-mesa-llamar-mesero-design.md`

## Global Constraints

- El `restaurant_id` nunca viaja en la petición: el panel lo toma de `restaurant.scope`, las rutas públicas del slug.
- Al cambiar Resources o códigos de error, actualizar a mano `restaurant-front/src/api/tipos.ts`.
- Código: 4 cifras con `random_int`, comparación con `hash_equals`.
- Fuerza bruta: 5 fallos por mesa → 429 durante 5 minutos (clave `codigo-mesa:{table_id}`).
- Caducidad: sin pedidos en `Order::ACTIVOS` y `session_opened_at` con más de 30 minutos.
- Ajuste `qr_table_code` (bool, por defecto `true`); apagado = comportamiento actual.
- `bill` pisa `waiter`; `waiter` no pisa `bill`; repetir el mismo aviso no reemite.
- Throttle de `/llamar`: 6/min.
- Errores: 409 `{ error: 'mesa_abierta' }`, 403 `{ error: 'codigo_mesa' }`, 429 `{ error: 'codigo_bloqueado', retry_after: <seg> }`.
- Comentarios y textos en español, con el tono del código existente.

## Review Focus

1. **Comensal que abrió la mesa recarga la página o cierra el navegador** — el código sigue en `localStorage` y entra sin volver a escribirlo. (Task 6, verificación manual.)
2. **Mesa cobrada y vuelta a ocupar por otro grupo** — el nuevo grupo abre la mesa con un código nuevo; el código viejo guardado en un móvil ya no sirve (403, y el front lo borra y vuelve a la pantalla de abrir/escribir). (Task 3 test `test_cobro_total_limpia_codigo_y_aviso` + Task 6.)
3. **Mesa abierta por el mesero sin QR (pedido manual del panel)** — no hay código vigente; el primero que escanea la abre y entra a la cuenta existente. (Task 1 test `test_abrir_mesa_con_pedidos_del_panel_genera_codigo`.)
4. **Código correcto después de 4 fallos** — entra y reinicia el contador de fallos. (Task 1 test `test_acierto_reinicia_los_fallos`.)
5. **Tests de QR existentes** (`MenuPublicoTest`, `MesaCompartidaTest`, `PropuestaQrTest`, `CobroMesaTest`) — deben seguir pasando; donde peguen a rutas públicas con el ajuste activo, abrir la mesa en `setUp` y mandar el código. (Task 2, paso final.)

---

### Task 1: Sesión de mesa (modelo, servicio, abrir)

**Files:**
- Create: `restaurant-api/database/migrations/2026_12_22_120000_add_session_and_call_to_tables.php`
- Create: `restaurant-api/app/Services/MesaSesion.php`
- Modify: `restaurant-api/app/Models/RestaurantTable.php` (fillable + casts)
- Modify: `restaurant-api/app/Http/Controllers/Api/SettingsController.php` (`qr_table_code` => bool, default `true`, regla de validación)
- Modify: `restaurant-api/app/Http/Controllers/Api/MenuController.php` (nuevo `openTable`; `public` devuelve `table_code_required`)
- Modify: `restaurant-api/routes/api.php`
- Test: `restaurant-api/tests/Feature/CodigoMesaTest.php`

**Interfaces:**
- Produces:
  - Columnas `tables.session_code` (string 4 nullable), `session_opened_at`, `call_type` (string 16 nullable), `called_at` (timestamps nullable).
  - `MesaSesion::requiereCodigo(int $restaurantId): bool`
  - `MesaSesion::vigente(RestaurantTable $mesa): ?string` — devuelve el código o null; si caducó lo limpia (y limpia el aviso).
  - `MesaSesion::abrir(RestaurantTable $mesa): string` — lanza `MesaYaAbierta` (o devuelve null y el controlador responde 409; elección del implementador) si hay código vigente.
  - `MesaSesion::verificar(RestaurantTable $mesa, ?string $code): ?JsonResponse` — null si pasa (o si el ajuste está apagado); 403/429 si no. Cuenta fallos con `RateLimiter`, `clear` al acertar.
  - `MesaSesion::cerrar(RestaurantTable $mesa): void` — limpia código y aviso.
  - Ruta `POST /menu/{restaurantSlug}/mesa/{qrCode}/abrir` → 201 `{ code: "0427" }` | 409 `mesa_abierta`; throttle `10,1`.

- [ ] **Step 1: Write the failing tests** en `CodigoMesaTest` (setUp como `MesaCompartidaTest`, con `qr_confirm=0`):
  - `test_abrir_mesa_libre_devuelve_codigo_de_4_cifras` — 201, `code` coincide con `/^\d{4}$/`, guardado en la mesa.
  - `test_abrir_mesa_ya_abierta_devuelve_409_sin_codigo` — 409, `error = mesa_abierta`, `assertJsonMissing(['code'])`.
  - `test_codigo_caduca_a_los_30_min_sin_pedidos` — abrir, `travel(31)->minutes()`, abrir de nuevo → 201 con otro registro.
  - `test_codigo_no_caduca_con_pedidos_activos` — abrir, crear pedido activo, `travel(2)->hours()`, abrir → 409.
  - `test_abrir_mesa_con_pedidos_del_panel_genera_codigo` — pedido activo sin código → abrir → 201.
  - `test_con_el_ajuste_apagado_abrir_no_genera_codigo` — `qr_table_code=0` → 200/201 con `code: null`, columna null.
  - `test_menu_publico_informa_si_pide_codigo` — `GET /menu/{slug}` trae `table_code_required: true`.
  - `test_cinco_fallos_bloquean_la_mesa` y `test_acierto_reinicia_los_fallos` — usando `GET /menu/{slug}/mesa/{qr}?code=…` (que Task 2 protege; marcar estos dos para Task 2 si se prefiere).

- [ ] **Step 2:** `php artisan test --filter=CodigoMesaTest` → FAIL (ruta inexistente).
- [ ] **Step 3:** Migración, modelo, servicio, ajuste, ruta y `openTable`.
- [ ] **Step 4:** `php artisan test --filter=CodigoMesaTest` → PASS (salvo los dos de bloqueo si se movieron a Task 2).
- [ ] **Step 5: Commit** — `git add` de los archivos de esta tarea; mensaje "La mesa se abre con un código".

### Task 2: Proteger las rutas públicas con el código

**Files:**
- Modify: `restaurant-api/app/Http/Controllers/Api/MenuController.php` (`tableState` lee `?code=`, devuelve `call_type`)
- Modify: `restaurant-api/app/Http/Controllers/Api/OrderController.php` (`storeFromQr` acepta `code` nullable string)
- Modify: tests existentes que usan rutas públicas
- Test: `restaurant-api/tests/Feature/CodigoMesaTest.php`

**Interfaces:**
- Consumes: `MesaSesion::verificar`, `MesaSesion::vigente`.
- Produces: `GET /menu/{slug}/mesa/{qr}?code=XXXX` → además `call_type: 'waiter'|'bill'|null`. `POST /orders/qr` acepta `code`. Con mesa sin abrir y ajuste activo: 403 `codigo_mesa` (el front abre primero).

- [ ] **Step 1: Failing tests:**
  - `test_ver_la_cuenta_sin_codigo_da_403` / `test_ver_la_cuenta_con_codigo_malo_da_403` / `test_ver_la_cuenta_con_codigo_bueno_da_200`.
  - `test_pedir_sin_codigo_da_403_y_no_crea_pedido` — `assertDatabaseCount('orders', 0)`.
  - `test_pedir_con_codigo_bueno_crea_el_pedido`.
  - `test_codigo_de_otra_mesa_no_sirve` — código de la mesa 6 contra la mesa 5 → 403.
  - `test_cinco_fallos_bloquean_la_mesa` — 5×403, 6º con código bueno → 429 `codigo_bloqueado` con `retry_after > 0`.
  - `test_acierto_reinicia_los_fallos` — 4 fallos, acierto 200, 4 fallos más siguen dando 403 (no 429).
  - `test_con_el_ajuste_apagado_no_se_pide_codigo` — pedir y ver sin `code` → OK.
- [ ] **Step 2:** `php artisan test --filter=CodigoMesaTest` → FAIL.
- [ ] **Step 3:** Llamar a `verificar` al inicio de `tableState` y `storeFromQr` (tras resolver la mesa).
- [ ] **Step 4:** `php artisan test` completo → los nuevos pasan; arreglar los existentes (Review Focus 5) abriendo la mesa en `setUp` y pasando el código, o apagando `qr_table_code` donde el test no trate del código. Expected: todo en verde (240 + nuevos).
- [ ] **Step 5: Commit** — "Sin código no se pide".

### Task 3: Llamar al mesero, pedir la cuenta, atender y reiniciar

**Files:**
- Modify: `restaurant-api/app/Services/MesaSesion.php` (`avisar`, `atender`)
- Modify: `restaurant-api/app/Http/Controllers/Api/MenuController.php` (`callWaiter`)
- Modify: `restaurant-api/app/Http/Controllers/Api/TableController.php` (`attend`, `resetCode`)
- Modify: `restaurant-api/app/Http/Controllers/Api/PaymentController.php` (`storeForTable`: si no quedan pedidos activos → `MesaSesion::cerrar` + evento)
- Modify: `restaurant-api/app/Events/TableStatusUpdated.php` (`broadcastWith` + `call_type`, `called_at`)
- Modify: `restaurant-api/app/Http/Resources/TableResource.php` (+ `session_code`, `call_type`, `called_at`; el código solo si está vigente)
- Modify: `restaurant-api/routes/api.php`
- Test: `restaurant-api/tests/Feature/LlamarMeseroTest.php`

**Interfaces:**
- Produces:
  - `MesaSesion::avisar(RestaurantTable $mesa, string $tipo): bool` — true si cambió (y entonces emite `TableStatusUpdated`).
  - `MesaSesion::atender(RestaurantTable $mesa): void`
  - `POST /menu/{slug}/mesa/{qr}/llamar` body `{ type: 'waiter'|'bill', code }` → 200 `{ call_type, called_at }`; throttle `6,1`.
  - `POST /tables/{table}/atender` → `TableResource`; `POST /tables/{table}/reiniciar-codigo` → `TableResource`. Ambas en el grupo protegido; `abort_if` de restaurante como `activeOrders`.

- [ ] **Step 1: Failing tests** (`Event::fake([TableStatusUpdated::class])`):
  - `test_llamar_al_mesero_guarda_el_aviso_y_emite` — `call_type = waiter`, `Event::assertDispatched`.
  - `test_repetir_el_aviso_no_reemite` — dos llamadas → `assertDispatchedTimes(..., 1)`.
  - `test_la_cuenta_pisa_al_mesero` y `test_el_mesero_no_pisa_la_cuenta`.
  - `test_llamar_sin_codigo_da_403`.
  - `test_tipo_invalido_da_422`.
  - `test_atender_limpia_el_aviso` (mozo autenticado con Sanctum, como los tests de mesas existentes).
  - `test_no_se_atiende_mesa_de_otro_restaurante` → 403.
  - `test_reiniciar_codigo_permite_abrir_de_nuevo` — reiniciar → abrir → 201.
  - `test_cobro_total_limpia_codigo_y_aviso` / `test_cobro_parcial_conserva_codigo_y_aviso` — vía `POST /payments/table/{table}` (copiar el armado de `CobroMesaTest`).
  - `test_table_resource_incluye_codigo_y_aviso` — `GET /tables` trae `session_code`, `call_type`, `called_at`.
- [ ] **Step 2:** `php artisan test --filter=LlamarMeseroTest` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `php artisan test` → todo verde.
- [ ] **Step 5: Commit** — "La mesa llama al mesero y pide la cuenta".

### Task 4: Tipos y API del frontend

**Files:**
- Modify: `restaurant-front/src/api/tipos.ts` (`Mesa` + `session_code: string | null`, `call_type: 'waiter' | 'bill' | null`, `called_at: string | null`; `EstadoMesaPub` + `call_type`; `MenuPub` + `table_code_required: boolean`)
- Modify: `restaurant-front/src/api/gestion.ts` (`qr_table_code: boolean`)
- Modify: `restaurant-front/src/features/ajustes/PanelLocal.tsx` (interruptor "Pedir código de mesa", junto a `qr_confirm`)

- [ ] **Step 1:** Cambios de tipos y el interruptor.
- [ ] **Step 2:** `npm run build` (en `restaurant-front/`) → sin errores de tipos.
- [ ] **Step 3: Commit** — "Tipos del código de mesa y los avisos".

### Task 5: Panel de mesas en tiempo real

**Files:**
- Create: `restaurant-front/src/features/mesas/useCanalMesas.ts` — mismo patrón que `useCanalCocina`: canal `canal(id, 'tables')`, `.listen('.table.status.updated', …)` invalida `['mesas']` y llama `onAviso` si el payload trae `call_type`; reutiliza el sonido de cocina si el ajuste de sonido está activo.
- Modify: `restaurant-front/src/features/mesas/Mesas.tsx`

**Interfaces:**
- Consumes: Task 4 tipos; rutas `POST /tables/{id}/atender`, `POST /tables/{id}/reiniciar-codigo`.

- [ ] **Step 1:** `EstadoMesa` decide por urgencia: `bill` "Quiere pagar" → `waiter` "Llama" → `proposed` "Pide" → pedidos activos "Espera" → estado de mesa. Con aviso: minutos desde `called_at` y botón "Atendido". Código visible en la tarjeta con botón "Reiniciar código" (confirmación simple). Ordenar no cambia; solo color y etiqueta.
- [ ] **Step 2:** Verificar en el navegador (preview) con `php artisan serve`, `reverb:start`, `queue:work`: llamar desde la carta → la tarjeta cambia sin recargar; "Atendido" la limpia.
- [ ] **Step 3: Commit** — "La sala de un vistazo".

### Task 6: Carta pública — abrir, escribir código, llamar

**Files:**
- Create: `restaurant-front/src/features/publico/CodigoMesa.tsx` — pantalla "Esta mesa ya está abierta" con 4 casillas numéricas (`inputMode="numeric"`, autoavance, pegar 4 cifras de una), errores 403 ("Código incorrecto") y 429 ("Demasiados intentos, espera N min").
- Modify: `restaurant-front/src/features/publico/MenuPublico.tsx`

**Interfaces:**
- Consumes: Task 1/2/3 rutas y errores; `table_code_required`.

- [ ] **Step 1:** Código guardado con `useRecordado` en `codigo:${slug}:${codigoMesa}`. Al cargar con mesa y `table_code_required`: sin código guardado → `POST /abrir`; 201 guarda; 409 muestra `CodigoMesa`. Con código guardado → se manda en `tableState` y al pedir; un 403 borra el guardado y vuelve a ese flujo.
- [ ] **Step 2:** En "Lo que han pedido": botones "Llamar al mesero" y "Pedir la cuenta" (`POST /llamar`); con `call_type` vigente muestran "Mesero avisado" / "Cuenta pedida" deshabilitados. Al que abrió la mesa, mostrar su código discretamente ("Código de la mesa: 7220 — compártelo con tu mesa").
- [ ] **Step 3:** Verificar en el navegador: móvil A abre y pide; móvil B (otra pestaña privada) ve la pantalla de código, entra y ve "misma cuenta"; código malo ×5 → mensaje de bloqueo; recarga de A no pide código (Review Focus 1); cobrar la mesa → A recibe 403 y vuelve a abrir (Review Focus 2).
- [ ] **Step 4: Commit** — "La carta pide el código y llama al mesero".

### Task 7: Documentación

- [ ] Actualizar `restaurant-api/CLAUDE.md` y `restaurant-front/CLAUDE.md` (sección de mesa compartida: código de sesión y avisos) y el conteo de tests en el `CLAUDE.md` raíz. Commit — "Documenta el código de mesa".
