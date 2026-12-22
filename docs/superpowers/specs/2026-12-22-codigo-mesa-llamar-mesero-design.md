# Código de mesa, llamar al mesero y pedir la cuenta — diseño

Fecha: 2026-12-22 · Aprobado en conversación por el dueño del proyecto.

## Intención

Un reel de la competencia (Automind) muestra el flujo completo de pedir por QR. Casi
todo ya lo tenemos: carta sin descargar nada, aviso al mesero para aceptar el pedido
(`proposed`), cocina Nuevo → En preparación → Listo, misma cuenta de la mesa y cobro
manual con datáfono. Faltan tres piezas:

1. **Código de mesa**, para dos cosas: **evitar pedidos falsos** (alguien con una foto
   del QR pidiendo desde fuera) y **unir cuentas** (quien llega tarde entra a la cuenta
   que ya está abierta).
2. **Llamar al mesero** y **Pedir la cuenta** desde el móvil del comensal.
3. **Ver toda la sala de un vistazo**: cada mesa coloreada por lo más urgente que tiene
   (quiere pagar, llama, pide, espera).

## Objetivos

- Solo quien está sentado en la mesa puede pedir, ver la cuenta y llamar.
- Todos los móviles de una mesa caen en la misma cuenta sin que el mesero intervenga.
- El mesero ve en tiempo real qué mesa lo llama y cuál quiere pagar, y lo despeja.

## No objetivos

- Pasarela de pago ("Pedir la cuenta" solo avisa; el cobro sigue siendo manual).
- Historial o métricas de llamadas (tiempo de respuesta del mesero, etc.).
- Notificaciones push fuera del panel.
- El "comenta MESA" del reel es publicidad, no función.

## Anti-objetivos

- Que el comensal que abrió la mesa tenga que hacer algo extra para pedir: el código
  solo se le pide a quien llega después.
- Que una mesa quede bloqueada para siempre porque alguien la abrió desde fuera.
- Que tocar "Llamar al mesero" diez veces mande diez avisos.

## Enfoques considerados

| Enfoque | Qué tiene | Por qué no / sí |
|---|---|---|
| **A. El primero que escanea abre la mesa y recibe el código** (elegido) | Igual que el reel; cero trabajo para el mesero | Cumple los dos objetivos. El hueco (abrir la mesa desde fuera) se cierra con caducidad, reinicio y la confirmación del mesero que ya existe |
| B. El mesero abre la mesa y dicta el código | Control total | Le suma trabajo al mesero; el reel vende lo contrario |
| C. Sin código, confiar en que el mesero acepta cada pedido | Nada que construir | No une cuentas ni frena a quien tiene una foto del QR |

## Diseño

### 1. Código de mesa

**Datos.** Columnas nuevas en `tables`:

- `session_code` (string 4, nullable): código vigente; null = mesa sin abrir.
- `session_opened_at` (timestamp, nullable).

No se expone en `qr_code` ni en el menú público; sí en `TableResource` para el panel
(el mesero se lo dice a quien no lo tenga).

**Abrir.** Endpoint público `POST /menu/{slug}/mesa/{qr}/abrir`:

- Si la mesa no tiene código vigente → genera uno de 4 cifras al azar (`random_int`),
  guarda `session_opened_at`, responde `{ code }`. El móvil lo guarda en
  `localStorage` por restaurante + mesa.
- Si ya tiene código vigente → 409 `mesa_abierta` (sin el código). El front muestra
  "Esta mesa ya está abierta" con cuatro casillas para escribirlo.

**Entrar con código.** Las rutas públicas de la mesa (`tableState`, `storeFromQr`,
llamar) reciben `code`. Comparación con `hash_equals`. Si falta o no coincide → 403
`codigo_mesa` y el front vuelve a pedirlo. Un código bueno se guarda igual que el del
que abrió.

**Fuerza bruta.** `RateLimiter` por mesa (clave `codigo-mesa:{table_id}`): 5 fallos →
bloqueo de 5 minutos para esa mesa, 429 con el tiempo restante. Por mesa y no por IP,
porque 10.000 combinaciones se prueban rápido rotando IPs.

**Caducidad.** El código se considera no vigente (y se limpia de forma perezosa al
consultarlo) cuando:

- la mesa no tiene pedidos activos (`Order::ACTIVOS`) **y**
- `session_opened_at` tiene más de 30 minutos.

Con eso, cobrar la mesa entera lo deja caducado de inmediato si se abrió hace más de
30 min. Además, al cobrar en `PaymentController::storeForTable`, si ya no quedan
pedidos activos en la mesa, se limpian `session_code`, `session_opened_at` y el aviso
(ver 2). Un cobro parcial no toca nada.

**Reinicio manual.** `POST /tables/{table}/reiniciar-codigo` (panel, rol mesero/admin):
borra el código. El siguiente que escanee abre la mesa de nuevo.

**Ajuste por restaurante.** `qr_table_code` (bool, por defecto `true`) en
`SettingsController`, igual que `qr_confirm`. Apagado: no se pide ni se genera código y
todo funciona como hoy. El menú público recibe el valor para saber si pedirlo.

### 2. Llamar al mesero y Pedir la cuenta

**Datos.** Columnas nuevas en `tables`:

- `call_type` (string nullable: `waiter` | `bill`).
- `called_at` (timestamp nullable).

Un solo aviso pendiente por mesa. `bill` pesa más que `waiter`: si hay `bill`
pendiente, un `waiter` no lo pisa; un `bill` sí pisa un `waiter`. Repetir el mismo
aviso no cambia nada ni vuelve a emitir.

**Endpoint público.** `POST /menu/{slug}/mesa/{qr}/llamar` con `{ type, code }`,
throttle 6/min. Requiere código vigente (si el ajuste está activo). Responde el aviso
vigente. Emite `TableStatusUpdated`, al que se le añaden `call_type` y `called_at` en
`broadcastWith`.

**Atender.** `POST /tables/{table}/atender` (panel): limpia el aviso y emite el evento.
Cobrar la mesa completa también lo limpia.

**Comensal.** En la vista "Lo que han pedido" de `MenuPublico.tsx`: botones "Llamar al
mesero" y "Pedir la cuenta". Tras tocarlos, el botón queda en "Mesero avisado" /
"Cuenta pedida" mientras el aviso siga pendiente (`tableState` devuelve `call_type`).

### 3. Plano de la sala

`TableResource` añade `session_code`, `call_type`, `called_at`. En `Mesas.tsx` cada
tarjeta toma el estado más urgente, en este orden:

1. Quiere pagar (`call_type = bill`)
2. Llama (`call_type = waiter`)
3. Pide (pedido `proposed`)
4. Espera (pedidos activos)
5. Estado de la mesa (libre, ocupada…)

Con aviso: tiempo desde `called_at` y botón "Atendido". El código de la mesa se ve en
la tarjeta con un botón para reiniciarlo. El panel ya escucha
`restaurant.{id}.tables`; basta con invalidar la consulta de mesas al recibir el evento.

### Contrato entre capas

- `restaurant-front/src/api/tipos.ts`: `Mesa` gana `session_code`, `call_type`,
  `called_at`; nuevos códigos de error `mesa_abierta`, `codigo_mesa`.
- `gestion.ts`: ajuste `qr_table_code`.
- Nada de `restaurant_id` en las peticiones: el panel lo deduce del token y las rutas
  públicas del slug, como ya se hace.

### Tests (backend)

Abrir mesa libre; abrir mesa abierta → 409; pedir/ver/llamar sin código o con código
malo → 403; con código bueno → OK; 5 fallos → 429; código caducado tras 30 min sin
pedidos; cobro total limpia código y aviso, cobro parcial no; `bill` pisa `waiter` y no
al revés; repetir aviso no reemite; atender limpia; ajuste apagado → todo como hoy;
código de otra mesa/restaurante no sirve. Los tests existentes de QR deben seguir
pasando (con el ajuste activo hay que mandar el código).

## Decisiones del constructor (marcadas como mías)

- Nombres de columnas y rutas de arriba.
- 30 minutos de caducidad, 5 intentos / 5 minutos de bloqueo, throttle 6/min al llamar.
- Sonido o vibración en el panel al llegar un aviso: opcional, si ya hay utilidad de
  sonido para pedidos nuevos se reutiliza.
- Texto y estilo exactos de los botones y de las casillas del código, siguiendo la
  paleta de marca de la carta (`lib/paleta.ts`).
