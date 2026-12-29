# CLAUDE.md — Backend (restaurant-api)

API en Laravel 12 para un SaaS multi-restaurante: gestión de menú, mesas con QR,
pedidos en tiempo real (cocina/mozos), pagos, inventario por ingredientes, reportes,
módulo financiero y bot de WhatsApp.

El frontend está en `../restaurant-front`, con su propio CLAUDE.md. **Cuando cambie
un contrato de la API —campos de un Resource, un enum, un código de error— hay que
mirar si el frontend lo consume**: sus tipos son un espejo escrito a mano de estos
Resources, y la mayoría de fallos entre las dos capas han salido de ahí.

## Estructura

```
restaurant-api/
    ├── app/
    │   ├── Console/Commands/ GenerateDailySummaries.php
    │   ├── Events/           4 eventos de broadcast
    │   ├── Http/
    │   │   ├── Controllers/Api/  27 controladores
    │   │   ├── Middleware/   RestaurantScope, FoodCourtScope, PlatformScope, EnsureUserRole, EnsurePlanFeature
    │   │   └── Resources/    5 API Resources
    │   ├── Jobs/             GenerateDailySummary.php
    │   ├── Models/           31 modelos
    │   └── Services/         Inventory, MesaSesion, Order, Plan, Image, Whatsapp, Carta, …
    ├── database/migrations/  48 migraciones
    ├── database/seeders/     Plan, Restaurant, User, Menu, Table
    ├── tests/Feature/        53 archivos en Feature · 525 tests en total
    └── routes/api.php, channels.php, console.php
```

Comandos (desde esta carpeta):

```bash
php artisan migrate:fresh --seed
```

```bash
php artisan serve
```

```bash
php artisan reverb:start
```

```bash
php artisan queue:work
```

`composer dev` levanta serve + queue + pail + vite en paralelo.

## Stack

- PHP 8.2 · Laravel 12 (estructura slim: `bootstrap/app.php`, sin `Kernel.php`)
- MySQL (`restaurante_db`) · queue/cache/session en driver `database`
- **laravel/sanctum** 4 — tokens Bearer (no cookies) para la SPA
- **laravel/reverb** 1 — WebSockets, `BROADCAST_CONNECTION=reverb`, puerto 8080
- **spatie/laravel-permission** 6 — instalado pero sin usar (ver "Autenticación")
- **intervention/image** 3 — subida de imágenes de productos y logo (`ImageService`)

## Multi-tenancy — regla central del proyecto

Todo el aislamiento entre restaurantes se hace con la columna `restaurant_id` y el
middleware `restaurant.scope` (`app/Http/Middleware/RestaurantScope.php`), que inyecta el
`restaurant_id` del usuario autenticado dentro del `Request`:

```php
$request->merge(['restaurant_id' => $user->restaurant_id]);
```

Por lo tanto, **en cualquier controlador nuevo**:

- Leer el tenant con `$request->input('restaurant_id')` — nunca de un parámetro del cliente.
- Filtrar **siempre** las consultas por `restaurant_id`.
- En route-model binding, validar pertenencia antes de tocar el modelo:
  `abort_if($model->restaurant_id !== $request->input('restaurant_id'), 403);`
  (patrón ya usado en `TableController` y `OrderController::authorizeRestaurant`).

No hay Global Scopes ni Policies; la verificación es manual en cada método.

**Hay tres middleware de cuenta, uno por tipo.** `auth:sanctum` acepta
el token de cualquier modelo, así que cada uno exige el suyo:

| Alias | Deja pasar | Inyecta | Al resto, 403 |
|---|---|---|---|
| `restaurant.scope` | `User` | `restaurant_id` | «Esta sesión no es de un restaurante.» |
| `food_court.scope` | `FoodCourtAdmin` activo | `food_court_id` | «Esta sesión no es de una plazoleta.» |
| `platform.scope` | `PlatformAdmin` activo | — | «Esta sesión no es de la plataforma.» |

**Las mesas son la excepción al patrón de arriba.** Las de plazoleta tienen
`restaurant_id` nulo, así que comparar ese campo no sirve para saber quién las
atiende. La regla vive en `User::puedeAtenderMesa()`: un restaurante opera las
suyas, y en una mesa de plazoleta entra el personal (admin, mesero, caja) de
cualquier local del mismo lote. **La cocina queda fuera**, porque la cuenta de esa
mesa junta pedidos de otros locales. La usan ver, `orders`, `atender` y
`reiniciar-codigo`; editar y borrar siguen siendo solo del dueño de la mesa. Y un
local de plazoleta no crea mesas: `POST /tables` responde 422 «Las mesas de este
local son de la plazoleta.».

**Crear un pedido desde el panel admite las mesas que `puedeAtenderMesa()` deja**:
las propias y las compartidas del lote. Otra da 422 en `table_id` («Esa mesa no
es de este local.»). Ver, cobrar y los pedidos de la mesa (`/tables/{id}`,
`/tables/{id}/orders`, `/payments/table/{id}`) **filtran siempre por el
`restaurant_id` del que pregunta**: en una mesa compartida hay pedidos de otros
locales y ninguno debe ver ni cobrar los ajenos.

**Las imágenes de `PUT /settings` solo se suben como archivo** (`logo`, `cover`):
`logo_url` y `cover_url` se ignoran, y al reemplazar solo se borra lo que está en
`logos/{id}/` o `covers/{id}/` de ese restaurante.

## Autenticación

**Alta de un restaurante.** `POST /api/auth/register` es la puerta de entrada al
servicio: crea el restaurante, su primer usuario admin y los ajustes iniciales en
una transacción, y devuelve un token para entrar sin iniciar sesión aparte. Arranca
probando Pro 14 días (ver *Suscripciones*); el slug se deriva del nombre y admite sufijo si está ocupado.
Ruta pública, 10 altas por hora (los locales de un lote se registran el mismo día
desde el mismo wifi). Con `food_court_code` (opcional) el local nace dentro de esa
plazoleta y hereda su `currency` y `timezone`, ignorando las del body; la sesión
trae `restaurant.food_court` (`{id, name, slug}` o `null`). Desde entonces
`PUT /api/settings` rechaza `currency` y `timezone` con 422 en ese local
(«La moneda y el horario los pone la plazoleta.»). Un código que no existe da 422
en `food_court_code`; antes de buscarlo se recorta y se pasa a mayúsculas.

- `POST /api/auth/login` acepta `email` + `password`, y opcionalmente `restaurant_id` o
  `restaurant_slug` (el email es único **por restaurante**, no global: `unique(email, restaurant_id)`).
- Devuelve `{ user, token, restaurant: { ..., plan: { has_whatsapp, has_inventory, has_reports, has_financials } } }`.
  El frontend usa esos flags del plan para mostrar/ocultar módulos.
- Rechaza usuarios con `is_active = false` (403) y actualiza `last_login_at`.
- `GET /api/auth/me`, `POST /api/auth/logout` (borra el token actual, 204).
- Roles: enum en `users.role` → `admin | waiter | kitchen | cashier`.

**Recuperar la contraseña** (`PasswordResetController`). `POST /auth/forgot-password`
(5 por hora, prefijo `recuperar`) manda **un correo con un enlace por cada
restaurante** en el que ese correo tiene un usuario activo, porque el email es
único por restaurante. Responde lo mismo exista o no la cuenta, y un fallo del
envío va al log sin cambiar la respuesta. El token se guarda como sha256 en
`user_password_resets` —no en `password_reset_tokens` de Laravel, que va por
email—, dura 60 minutos, sirve una vez y pedir otro anula el anterior.
`POST /auth/reset-password` cambia la contraseña y **borra todos los tokens de
Sanctum** del usuario. El enlace sale de `config('app.frontend_url')`, el primer
origen de `FRONTEND_URL`.

**Un correo puede administrar varios restaurantes**, porque el email es único por
restaurante y no globalmente. Cuando eso ocurre, el login devuelve **409** con la
lista de restaurantes a los que pertenece —solo tras verificar la contraseña, así
que no filtra nada— y el cliente repite la petición con `restaurant_slug`.

**Autorización por rol.** El middleware `role` es propio
(`app/Http/Middleware/EnsureUserRole.php`) y resuelve contra la columna `users.role`:
`->middleware('role:admin')` o `role:admin,cashier`. Devuelve 401 sin usuario y 403 sin rol.
`spatie/laravel-permission` sigue instalado y su migración corre, pero **no se usa**: `User`
no tiene el trait `HasRoles` y no hay filas en `model_has_roles`. Se puede desinstalar.

## Panel de la plazoleta (`/api/plazoleta`)

Una plazoleta agrupa locales independientes que comparten mesas. Su administrador
es una cuenta aparte (`food_court_admins`): entra por
`POST /api/auth/plazoleta/register|login` y su grupo usa `auth:sanctum` +
`food_court.scope`, que saca `food_court_id` del token. **Nunca ve ventas, pedidos
ni caja de los locales.**

| Ruta | Qué hace |
|---|---|
| `GET /me`, `POST /logout` | la sesión |
| `GET /`, `PUT /` | datos, marca y reglas (`table_code_required`, `waiter_confirm`, `staff_cross_orders`). `currency`, `timezone` y `slug` no se editan |
| `POST /codigo` | `join_code` nuevo; el viejo deja de servir y nadie sale |
| `GET /locales` | `id, name, slug, logo_url, brand_color, is_active, created_at` |
| `DELETE /locales/{restaurant}` | lo saca (204); 409 con pedidos abiertos en mesas del lote |
| `GET\|POST /mesas`, `PUT\|DELETE /mesas/{mesa}` | mesas compartidas; crear da 403 (`resource: shared_tables`) sin cupo en el plan del lote; 409 al borrar una con pedidos abiertos |
| `GET /plan`, `POST /plan-requests`, `DELETE /plan-requests/{id}` | el plan del lote y pedir uno mayor |

Un local o una mesa de otra plazoleta dan **404**, no 403. Las imágenes solo se
suben como archivo (`logo`, `cover`, en `multipart/form-data` con `POST` +
`_method=PUT`) y se quitan con `remove_logo` / `remove_cover`; `logo_url` y
`cover_url` se ignoran.

## La carta del lote (plazoleta, fase 3)

Rutas públicas de `LotePublicoController`, gemelas de las de la carta de un local:

| Ruta | Qué hace |
|---|---|
| `GET /lote/{slug}?qr=` | lote, mesa, `table_code_required`, `staff_cross_orders` y locales activos (`name, slug, logo_url, brand_color`) |
| `GET /lote/{slug}/mesa/{qr}?code=` | la cuenta de la mesa con los pedidos de **todos** los locales; cada ronda trae `restaurant {name, slug}` |
| `POST /lote/{slug}/mesa/{qr}/abrir`, `…/llamar` | lo mismo que en un local; el aviso sale en la sala de todos |
| `POST /orders/lote` | `food_court_slug`, `qr_code`, `code`, `items`… → `{orders: [...]}`, uno por local |

La carta de cada local sigue saliendo de `GET /menu/{slug}`. La cuenta la arma
`MenuController::cuentaPublica()`, compartida por las dos cartas.

- **El pedido es todo o nada.** Se comprueban primero todos los locales —que el
  plato sea de un local activo del lote, el cupo diario de cada plan, el menú
  exprés de cada cocina («La cocina de Sushi está a tope…»)— y solo después se
  crean, en una transacción.
- **Las reglas son las del lote**: `MesaSesion::requiereCodigoEn()` lee
  `table_code_required` en una mesa compartida (no el `qr_table_code` del
  local), y el estado inicial sale de `waiter_confirm`, no de `qr_confirm`.
- **Pedido cruzado.** `POST /orders` acepta `restaurant_slug` en una mesa
  compartida si el lote tiene `staff_cross_orders`: el pedido es del otro local,
  con `user_id` nulo (un usuario de otro restaurante descuadraría sus reportes
  por mesero) y la nota «Tomado por {nombre} de {local}». No admite `customer_id`,
  que es de la agenda del local propio. Sin la regla, 422 en `restaurant_slug`.
- **La mesa se libera cuando ya no queda nada de nadie.** Cobrar lo de un local
  cierra sus pedidos; el código y la ocupación siguen mientras otro local tenga
  algo abierto, porque `cerrarSiSinPedidos` y `liberarMesaSiProcede` miran la
  mesa entera. Al crear un pedido, `OrderService` marca ocupada también una mesa
  del lote (antes solo las de `restaurant_id` propio, y las compartidas nunca).

Cubierto por `tests/Feature/PlazoletaPedidosTest.php`.

## WebSockets (Reverb)

Canal privado único parametrizado, autorizado en `routes/channels.php`:

```
restaurant.{restaurantId}.{scope}     scope = kitchen | waiters | tables | admin
```

La autorización compara `user->restaurant_id === restaurantId`. El endpoint de auth es
`POST /api/broadcasting/auth` (`BroadcastController`), fuera del grupo con `restaurant.scope`
pero bajo `auth:sanctum`.

| Evento | Canal | `broadcastAs` | Se dispara en |
|---|---|---|---|
| `OrderCreated` | `.kitchen` | `order.created` | `OrderController@store` |
| `OrderStatusUpdated` | `.kitchen`, `.waiters` | `order.status.updated` | `OrderController@updateStatus` |
| `TableStatusUpdated` | `.tables` | `table.status.updated` | al liberar la mesa al cobrar; aviso al mesero, atender y reiniciar código |
| `LowStockAlert` | `.admin` | `stock.low` | `InventoryService` al cruzar el mínimo |

Todos los eventos definen `broadcastWith()` con un payload plano pensado para el front.

**Los eventos se encolan.** Implementan `ShouldBroadcast` (no `ShouldBroadcastNow`) y
`QUEUE_CONNECTION=database`, así que **sin `php artisan queue:work` no se emite nada**: los
jobs se acumulan en la tabla `jobs` en silencio, sin error visible. Para desarrollo hacen
falta tres procesos a la vez:

```bash
php artisan serve
```

```bash
php artisan reverb:start
```

```bash
php artisan queue:work
```

Verificado de punta a punta con un cliente WebSocket (protocolo Pusher) contra Reverb:
`order.created` llega solo a cocina; `order.status.updated` a cocina y mozos en cada
transición; `table.status.updated` al canal de mesas al liberarse; y `stock.low` al canal
admin. Un intento de suscribirse al canal de otro restaurante devuelve 403 en
`/api/broadcasting/auth`.

## Máquina de estados del pedido

Definida como constante `TRANSITIONS` en `OrderController`; toda transición inválida
devuelve 422 con la lista de estados permitidos.

```
proposed    → pending | cancelled
pending     → preparing | cancelled
preparing   → ready | cancelled
ready       → delivered | on_the_way
on_the_way  → delivered
delivered   → closed
closed, cancelled → (terminales)
```

`proposed` es el pedido que arma el comensal desde el QR de la mesa: no baja a
cocina hasta que el mesero lo confirma, y confirmarlo sella `confirmed_at`. Es
opcional por restaurante (ajuste `qr_confirm`, activado por defecto): apagado,
el pedido del QR nace directamente en `pending`. `OrderCreated` enruta según el
estado — una propuesta va al canal `.waiters`, no a `.kitchen`.

**La lista de estados activos vive en `Order::ACTIVOS`.** Estaba duplicada en
`TableResource` y `TableController`, y al añadir `proposed` una copia se quedó
atrás: la mesa salía ocupada pero sin mostrar el pedido recién llegado.

Cada transición estampa su timestamp (`preparing_at`, `ready_at`, `delivered_at`, `closed_at`).
Al pasar a `closed`: si no quedan pedidos activos en la mesa, la mesa vuelve a `available`
(+ evento) y se descuenta el inventario vía `InventoryService::deductForOrder()`.

Nota: el enum de la migración incluye además `paid`, que ninguna transición usa.

## La mesa es la cuenta compartida

Con el QR, **cada comensal manda su propio pedido**: cuatro personas sentadas
juntas escanean el mismo adhesivo y salen cuatro `orders` con el mismo
`table_id`. No hay tabla de sesión ni concepto nuevo — la cuenta abierta de la
mesa son sus pedidos en `Order::ACTIVOS`, y al cobrarlos pasan a `closed` y
desaparecen solos. La sesión es implícita y se cierra sola.

De ahí salen tres reglas que es fácil romper:

- **`GET /menu/{slug}/mesa/{qrCode}`** (público) devuelve lo que lleva la mesa
  para el propio comensal. Pide además el código de la mesa (abajo), porque el QR
  solo no demuestra que haya alguien sentado. Aun así solo salen líneas, estados y
  totales — nunca el teléfono ni el nombre del cliente registrado, porque el ajuste
  puede estar apagado y el QR está impreso a la vista de cualquiera que pase.
- **`TableResource` agrega por mesa.** `active_order` es *el que reclama
  atención* (una propuesta sin confirmar si la hay, si no el más viejo), no "el"
  pedido. El dinero va en `active_total` y el conteo en `active_orders_count`:
  con el total de un solo pedido, el plano de sala decía que la mesa debía
  50.000 cuando debía el triple.
- **El reparto no hay que calcularlo.** `Order::repartoPorComensal()` agrupa por
  `diner_name` y suma, y lo exponen tanto el estado público de la mesa (`diners`)
  como la respuesta del cobro (`pending`). Dos reglas que no conviene cambiar sin
  pensarlo: se agrupa por el nombre **normalizado** pero se muestra el primero que
  se escribió —"ana" y "Ana" son la misma persona—, y los pedidos **sin nombre van
  a un solo grupo**, al final. Repartirlos en uno por pedido sería inventarse
  deudores que no se sabe si existen.
- **La propina es voluntaria y va aparte.** Los dos endpoints de cobro aceptan
  `tip`, que se suma a lo que hay que cubrir y se guarda en `payments.tip_amount`
  (en la mesa, en el último pago, como el vuelto). El invariante pasa a ser
  `amount - change_amount - tip_amount` = total del pedido, y los reportes no la
  ven porque cuentan pedidos. El ajuste `tip_percent` (10 por defecto, 0 la
  apaga, máximo 30) es solo lo que la caja sugiere.
- **`POST /payments/table/{table}`** cobra todos los pedidos de la mesa a la vez.
  Sigue habiendo un `Payment` por pedido —`payments.order_id` no es nulable— pero
  se crean en una transacción, el vuelto se calcula sobre el total de la mesa y
  se carga en el último, de forma que `amount - change_amount` sigue siendo el
  total de cada pedido. **Rechaza cobrar si hay propuestas sin confirmar**: sería
  dar por buena una comanda que el mesero no ha mirado, y dejarla fuera del cobro
  tampoco sirve porque la mesa quedaría ocupada justo después de pagar.
- **El cobro parcial va por `order_ids`, no por nombre de comensal.** El reparto
  ya dice qué pedidos son de quién, así que al cobrar no hay que volver a casar
  nombres ni decidir cómo se piden "los que no pusieron nombre"; y admite
  agrupaciones que un nombre no expresa —Ana y Luis pagando juntos es una lista,
  no un caso especial. Con alcance parcial **la comprobación de propuestas se
  reduce a los pedidos elegidos**: que Luis no haya confirmado no es asunto de
  Ana, y ahí la mesa sigue abierta a propósito.

## El código de la mesa y los avisos

Un QR impreso se puede fotografiar y usar desde casa. Por eso la mesa tiene una
sesión con un **código de 4 cifras** (`tables.session_code`): el primero que
escanea la abre y lo recibe, y quien llega después lo escribe, con lo que todos
caen en la misma cuenta sin que el mesero intervenga. Toda la regla vive en
`Services/MesaSesion`.

| Ruta | Quién | Qué hace |
|---|---|---|
| `POST /menu/{slug}/mesa/{qr}/abrir` | público, 10/min | devuelve el código; 409 `mesa_abierta` (sin él) si ya lo tiene otro |
| `GET /menu/{slug}/mesa/{qr}?code=` | público | la cuenta y el `call_type` pendiente |
| `POST /orders/qr` con `code` | público | pide |
| `POST /menu/{slug}/mesa/{qr}/llamar` con `type`, `code` | público, 6/min | `waiter` o `bill` |
| `POST /tables/{table}/atender` | personal | quita el aviso |
| `POST /tables/{table}/reiniciar-codigo` | admin, mesero | cierra la sesión |

El ajuste `qr_table_code` (activado por defecto) lo apaga todo: `abrir` responde
`code: null` y ninguna ruta pide nada. `TableResource` expone `session_code`,
`call_type` y `called_at` al panel para que el mesero pueda dictar el código; el
menú público solo dice si hace falta (`table_code_required`).

**Fuerza bruta.** Cinco códigos fallados bloquean la mesa 5 minutos (429
`codigo_bloqueado` con `retry_after`). El freno es por mesa y no por IP, porque
10.000 combinaciones se prueban rápido rotando direcciones. Solo cuentan los
fallos —no mandar código no gasta intento— y **acertar no limpia el contador**: la
carta consulta la mesa en bucle con el código bueno y eso regalaría intentos a
quien prueba desde fuera. El bloqueo va en su propia clave para que dure entero
desde el quinto fallo.

Mientras dura el bloqueo **hasta el código bueno recibe 429**, y es a propósito:
si pasara, quien prueba sabría que acertó. Los fallos contra una mesa sin abrir no
cuentan, porque no hay código que adivinar. Queda un coste asumido: alguien que
tuvo el QR en la mano puede seguir bloqueando esa mesa 5 minutos desde fuera; el
mesero lo quita con `reiniciar-codigo`.

Por eso **`POST /orders/qr` exige `qr_code` y no admite `table_id`** (sin él, 422).
El slug es público y los ids son secuenciales: cualquiera habría bloqueado
cualquier mesa abierta sin haber visto nunca su QR. El personal pide por `/orders`,
con sesión.

**Cupos por ruta.** Todo `throttle:` público lleva su prefijo (`login`, `menu`,
`estado-mesa`, `pedido-qr`…): sin él Laravel los cuenta todos juntos por IP, y los
móviles consultando la mesa en bucle dejaban sin cupo a los pedidos y al login del
personal. `abrir` y `llamar` usan limitadores con nombre (`AppServiceProvider`)
por IP **y QR**, porque las mesas comparten el wifi del local y unas gastarían el
cupo de las otras.

**La sesión la cierra cobrar.** `OrderService::close` llama a
`cerrarSiSinPedidos()`: cuando no queda ningún pedido activo se van el código, el
aviso y los contadores de intentos. Un cobro parcial no toca nada, y **anular,
rechazar una propuesta o borrar un pedido tampoco**: eso no echa a quien sigue
sentado. Para las mesas abandonadas, o abiertas desde fuera, el código caduca si
no hay pedidos activos y se abrió hace más de 30 minutos; la caducidad es
perezosa, se aplica en `vigente()` al consultarlo, sin tarea programada. Y para no
esperar está `reiniciar-codigo`.

**Un aviso pendiente por mesa** (`call_type`, `called_at`). `bill` pesa más que
`waiter`: pisa al otro y no se deja pisar. Repetirlo no reemite ni reinicia el
reloj —diez toques son un aviso—, pero `avisar()` sí renueva `session_opened_at`,
para que la caducidad no se lleve una llamada recién hecha. «Pedir la cuenta»
solo avisa; el cobro sigue siendo manual.

## Pedidos tomados sin conexión

El panel guarda en el móvil los pedidos que el mesero toma sin señal y los
reenvía al volver. `POST /orders` acepta `client_uuid` (opcional, UUID), que se
guarda en `orders.client_uuid` con `unique(restaurant_id, client_uuid)`. **Si
llega uno que ya existe, devuelve ese pedido con 200 en vez de crear otro**: el
primer envío pudo llegar y perderse solo la respuesta, y el reintento mandaría
dos veces el plato a la cocina. Se comprueba antes del cupo diario (repetir no
es pedir otra vez) y, si dos reintentos chocan en el índice, el perdedor
devuelve el del ganador. El mismo UUID en otro restaurante es otro pedido.
Cubierto por `tests/Feature/PedidoSinConexionTest.php`.

**Lo agotado no entra**, venga de donde venga. `validarPedido`, común a las tres
altas (panel, QR y lote), rechaza platos y opciones con `is_available` falso:
422 `agotado` con `products` y `additionals` por nombre («Se agotó Tres Leches.
Quítalo del pedido y vuelve a enviarlo.»). El panel y la carta ya los esconden,
pero un pedido que esperó en la cola sin señal, o un carrito guardado en el
móvil desde antes, puede traerlos. Un pedido ya recibido (mismo `client_uuid`)
se devuelve aunque el plato se agote después. Cubierto por
`tests/Feature/PlatosAgotadosTest.php`.

## Tipos de pedido

`orders.type` es `dine_in | delivery | counter | takeaway`.

`counter` es la venta de barra: nadie ocupa una mesa. **`takeaway` es la mesa que
se lleva parte de lo que pidió** — conserva su `table_id`, entra en la misma
cuenta y ocupa la mesa igual, porque la gente sigue sentada mientras espera.
Mezclarlo con `counter` contaría como venta de mostrador algo que se consumió en
salón y desplazaría los reportes.

Desde el QR el comensal solo puede elegir entre los de `Order::TIPOS_QR`
(`dine_in`, `takeaway`): un domicilio o un pedido de barra los abre el personal.

`OrderService::create` marca la mesa ocupada **cuando el pedido tiene
`table_id`**, sin mirar el tipo. Comprobar `type === 'dine_in'` dejaba sin marcar
la mesa de un `takeaway` pedido desde el salón.

## Modelo de datos

Las tablas base llevan el prefijo `2026_04_01_0101xx`, en orden de dependencias:

`plans` → `restaurants` → `restaurant_settings`, `users`, `shifts` → `categories` →
`products` → `additional_groups` → `additionals` → `product_additional_groups` →
`zones` → `tables` → `customers` → `whatsapp_sessions` → `orders` → `order_items` →
`order_item_additionals` → `payments` → `ingredients` → `product_ingredients` →
`inventory_movements` → `fixed_costs` → `financial_goals` → `daily_summaries` → `subscriptions`

Puntos a recordar:

- `RestaurantTable` mapea a la tabla **`tables`** (`protected $table = 'tables'`), porque
  `Table` choca con el Query Builder. La FK en `orders` es `table_id`.
- `Additional` cuelga de `AdditionalGroup` por `group_id` (no `additional_group_id`).
- Los grupos de adicionales se asocian a productos por el pivote `product_additional_groups`
  con clave primaria compuesta.
- `order_items` y `order_item_additionals` **desnormalizan** `product_name`,
  `additional_name`, `unit_price` y `extra_price`: el histórico del pedido no cambia si
  luego se edita el menú. Mantener este patrón.
- `daily_summaries` es la fuente de datos de todo el módulo financiero y de reportes
  (`unique(restaurant_id, date)`). La escribe el job diario — ver sección propia abajo.
- Precios en `decimal`, moneda por defecto COP, timezone `America/Bogota`.
- Métodos de pago pensados para Colombia: `cash, card, nequi, daviplata, bancolombia, transfer, other`.

## Resumen diario (`daily_summaries`)

Pipeline que alimenta `ReportController` y todo `FinancialController`:

```
Schedule (routes/console.php, 04:00)
  → summaries:generate            app/Console/Commands/GenerateDailySummaries.php
    → GenerateDailySummary job    app/Jobs/GenerateDailySummary.php   (uno por restaurante)
      → daily_summaries
```

- Solo cuentan las órdenes en estado `closed`, filtradas por `closed_at`.
- **La app corre en UTC y los restaurantes en `America/Bogota`**: el job convierte los
  límites del día local del restaurante a UTC antes de filtrar. Sin eso, el corte del día
  quedaría desplazado 5 horas. Cualquier reporte nuevo debe hacer lo mismo.
- `total_cost` se estima con `products.cost × quantity` de los `order_items`.
- Idempotente (`updateOrCreate` sobre `restaurant_id + date`): se puede reprocesar cualquier
  fecha. Un día sin ventas escribe una fila en cero, no la omite.
- Requiere un worker activo (`php artisan queue:work`), salvo que se use `--sync`.

Reprocesar a mano:

```bash
php artisan summaries:generate 2026-03-10 --sync
```

Cubierto por `tests/Feature/GenerateDailySummaryTest.php` (zona horaria, idempotencia, día vacío).

### Regla: en vivo vs. consolidado

`daily_summaries` **solo contiene días ya cerrados**. Leer de ahí el día en curso devuelve 0.
Todo endpoint que reporte cifras debe seguir este reparto:

| Periodo | Fuente |
|---|---|
| Hoy (y ayer) | En vivo desde `orders` (`status = closed`, filtrado por `closed_at`) |
| Días pasados, mes, tendencias | `daily_summaries` |
| Mes en curso | `daily_summaries` hasta ayer **+** hoy en vivo |

`FinancialController::liveDay()` implementa la parte en vivo y usa la misma definición de
venta que el job (orden cerrada), para que las cifras reconcilien entre endpoints.

### Fechas: siempre en la zona del restaurante

Nunca usar `now()` para calcular hoy/ayer/inicio de mes: la app corre en UTC. Usar los
helpers del modelo `Restaurant`:

```php
$restaurant->localNow();              // Carbon en la zona del restaurante
$restaurant->dayBoundsUtc('2026-08-16'); // [inicio, fin] UTC de ese día local
```

Ambos los usan `GenerateDailySummary` y `FinancialController`.

## Bot de WhatsApp (Meta Cloud API)

```
POST /api/webhook/whatsapp  →  WhatsappController
  → resuelve el restaurante por el número que recibió el mensaje
  → WhatsappBotService (máquina de estados)     → WhatsappService (envía a Meta)
```

**Multi-inquilino por número.** Cada restaurante atiende con su propio
`restaurants.whatsapp_number`; el webhook compara solo los dígitos del
`metadata.display_phone_number` que manda Meta. Un mensaje a un número sin
restaurante asociado se registra y se ignora.

Estados en `whatsapp_sessions.state`, con el carrito y las listas mostradas en
`context`:

```
greeting → category → product → additionals → quantity → cart → address →
confirm → (pedido creado)
```

El paso de adicionales **se salta** si el producto no tiene ninguno, para no
alargar la conversación. Cuando los tiene, se recorren grupo por grupo: los de
tipo `multiple` aceptan varios números separados por coma, los `single` se
quedan con el primero válido, y los `is_required` no admiten responder *0*.
Solo se ofrecen adicionales con `is_available`. El precio unitario guardado
incluye los extras, igual que en `OrderController`, para que ambos caminos
cuadren.

Las listas que ve el usuario se guardan en el contexto: el «2» que responde solo
significa algo contra lo que se le mostró. Atajos en cualquier punto: *menú*,
*hola* e *inicio* reinician; *cancelar* aborta.

Reglas que conviene no romper:

- **El webhook siempre responde 200.** Cualquier otro código hace que Meta
  reintente en bucle; los fallos van al log.
- **Se descarta el reintento del mismo `message_id`** (guardado en el contexto);
  si no, un reintento de Meta avanzaría la conversación dos veces.
- Todo el payload se trata como entrada externa y se comprueba nivel a nivel.
- La sesión caduca a las 2 horas: un carrito viejo no se reanuda al día siguiente.
- El pedido nace como `delivery`, `pending` y con `user_id` nulo (lo origina el
  cliente, no el personal), y respeta el cupo `max_daily_orders` del plan.
- Solo se procesan mensajes de tipo `text`; audio, imágenes y ubicación aún no.

Config en `services.whatsapp`: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` y
`WHATSAPP_VERIFY_TOKEN`. Sin token ni phone_id el servicio no envía nada y lo
avisa por log. Cubierto por `tests/Feature/WhatsappBotTest.php` con `Http::fake`.

## Merma

`POST /products/{product}/waste` (`quantity` platos, `reason`) descuenta la receta
entera del plato como movimientos `waste`, uno por ingrediente, con el motivo
delante: «Se cayó · Bandeja Paisa ×2». Un plato sin receta da 422 en vez de
registrar una merma vacía. `GET /inventory/waste` suma el costo del mes local
(`quantity × unit_cost`) y lo agrupa por lo que va antes del primer « · », así
que cuadran la merma de un plato y la de un ingrediente suelto. Las dos rutas van
bajo `plan.feature:inventory`.

## Compras, margen y vencimientos

Todo bajo `plan.feature:inventory`.

- **`GET /inventory/purchases?days=`** (7 por defecto): el consumo diario sale de
  los movimientos `out` + `waste` de los últimos 28 días; se sugiere
  `consumo × días + mínimo − stock`. Sin consumo, solo entra lo que está bajo el
  mínimo, y se lleva al doble del mínimo.
- **`GET /inventory/margins`**: costo de la receta contra el precio de cada plato
  con receta. En rojo si pasa de `food_cost_target` (35 % por defecto), con el
  precio que lo devolvería al objetivo, redondeado a la centena. **Una entrada
  con `unit_cost` actualiza `cost_per_unit` del ingrediente**, así una subida del
  proveedor llega sola al margen.
- **Lotes y FEFO** (`ingredient_batches`). Una entrada con `expires_on` abre un
  lote; lo que baja el stock se descuenta primero de la parte sin lote (lo de
  antes de anotar fechas) y luego por fecha de vencimiento. `ingredients.stock`
  sigue mandando: los lotes solo siguen la parte fechada.
  `GET /inventory/expiring?days=` (3 por defecto) lista lo que vence o ya venció
  comparando **fechas de calendario** en la zona del restaurante, y
  `POST /inventory/batches/{batch}/discard` lo tira como merma de ese lote.

## Caja por turno (cierre ciego)

`ShiftController`, roles admin y cashier: `GET /shifts/current`, `POST /shifts`
(`opening_cash`; 409 si ya hay una abierta) y `POST /shifts/{shift}/close`
(`counted_cash`). **Mientras está abierta no se expone cuánto debería haber**: si
quien cuenta viera la cifra, contaría hasta llegar a ella. Al cerrar se guarda lo
esperado (`base + Σ(amount − change)` de los pagos en efectivo del turno; la
propina en efectivo entra al cajón), la diferencia y los totales por método.
`GET /shifts`, solo admin, da los últimos 30 cierres.

## Carga de la cocina y menú exprés

`GET /kitchen/load` (`Services/CargaCocina`) da el nivel `normal | cargada |
saturada` con dos cifras: el promedio de minutos hasta `ready_at` de la última
hora y el pedido más viejo en cola, que avisa antes de que el promedio se
entere. El umbral es `kitchen_alert_minutes` (20). **El menú exprés no se
enciende solo**: con `express_mode` la carta pública deja fuera los platos de
más de `express_max_minutes` (los de 0 minutos se quedan) y `POST /orders/qr`
los rechaza con 422 `menu_expreso`, por si la carta se cargó antes.

## Un plato compartido

`POST /orders/{order}/items/{item}/split` (`diners`, admin/mesero/caja) divide una
línea entre su comensal y otros. **Se divide dinero, no platos**: la línea
original conserva sus unidades y una parte del precio (`shared_parts`), y cada
otro comensal recibe un pedido `delivered` con una línea de `quantity = 0` y su
parte (`shared_from_id`). Así inventario, costo y ranking cuentan el plato una vez
sin tocar sus consultas, la cocina no ve nada nuevo y el cobro por `order_ids`
sigue igual. Un precio entero se parte en enteros y el sobrante va a la original.
Solo mesa, confirmado, sin cobrar y una vez por línea.

## Carta desde foto (Claude)

Solo admin y solo con `plans.has_menu_import` (Pro; la migración lo enciende en
el plan `pro` porque el sembrado no toca planes que ya existen).
`CartaFotoController`:

| Ruta | Qué hace |
|---|---|
| `GET /menu-import` | `available` (hay clave), `limit`, `used`, `remaining` del mes |
| `POST /menu-import/read` | `photo` (jpg/png/webp, 10 MB) → `{categories, usage}`; **no crea nada** |
| `POST /menu-import` | crea el borrador revisado; reutiliza categorías con el mismo nombre |

- **Leer y guardar van separados a propósito**: la IA se equivoca a veces con
  los precios, y un precio mal leído que entra solo a la carta lo cobra la caja.
  Guardar exige precio en cada plato y respeta el cupo `max_products` del plan
  (403 con `resource: products`).
- **Lo paga la plataforma por uso.** `Services/Carta/LectorClaude` llama a la
  API de Claude con el SDK oficial (`anthropic-ai/sdk`), modelo
  `ANTHROPIC_MENU_MODEL` (`claude-opus-5-6`), salidas estructuradas
  (`output_config.format` con esquema JSON), esfuerzo `medium` y
  `fallbacks: 'default'`. Solo `end_turn` trae JSON válido: `refusal`,
  `schema_enforcement_failed` y `max_tokens` se descartan. Cuesta unos USD 0,15
  por foto.
- **Tope mensual por restaurante** (`MENU_IMPORT_MONTHLY_LIMIT`, 10), contado en
  `menu_imports` con el mes **del restaurante**. Cuenta toda lectura que gastó
  tokens, acierte o no; un fallo de la API antes de leer no cuenta.
- La foto se reduce a 1568 px de lado largo antes de mandarla: más no lee mejor
  y cuesta más. La respuesta marca `exists` en las categorías y platos que ya
  están, para no duplicarlos sin querer.
- **Tarda.** Una carta larga puede pasar del minuto: el controlador sube
  `set_time_limit` a 200 s y nginx tiene una `location` propia con 200 s.
- Sin `ANTHROPIC_API_KEY`, `available` es falso y leer da 503
  `no_configurada`. Los tests no hablan con Anthropic: `LeeCartas` es una
  interfaz (`CartaFotoTest` usa un lector falso, `LectorClaudeTest` el real con
  HTTP simulado).

## Sugerencias en el carrito

`products.is_suggested` lo marca el dueño; la carta pública lo expone y los
ofrece en «¿Algo más?». Sin algoritmo, a propósito.

## Planes y límites

`plans` define `max_tables`, `max_products`, `max_daily_orders` (0 = ilimitado) y los flags
`has_whatsapp`, `has_inventory`, `has_reports`, `has_financials`.
Seeder: `free` (2 mesas / 20 productos / 20 pedidos día), `basic` ($49.000/mes),
`pro` ($99.000/mes, todo ilimitado).

Cada plan es de un tipo (`audience`): `restaurant` o `food_court`. Los de plazoleta
limitan `max_locals` y `max_shared_tables` (`PlanService::foodCourt*`) y se siembran
como `plazoleta_free` / `plazoleta_basic` / `plazoleta_pro`. **Los precios de
partida son provisionales**: mandan los que se guarden desde el panel de la
plataforma. `PlanSeeder` usa `firstOrCreate` para no pisarlos, y el contenedor lo
corre en cada arranque para que un plan nuevo llegue al servidor.

`GET /api/plans` (público) da los de restaurante; con `?para=food_court`, los del lote.

## Suscripciones (cobro manual)

No hay pasarela de pago. El restaurante paga por fuera —transferencia, Nequi— y
el pago se registra a mano. Es deliberado: el objetivo de esta etapa es ganar
clientes, no automatizar el cobro.

```bash
php artisan subscription:activate el-rincon-de-prueba pro --periods=2 --reference="NEQUI-4471"
```

```bash
php artisan subscription:list --expiring=7
```

Reglas del modelo:

- `restaurants.plan_id` sigue siendo la **fuente de verdad** de límites y
  funciones. La suscripción es el registro comercial: qué se pagó y hasta cuándo.
- **Cada activación crea su propia fila**, no actualiza la anterior: así queda el
  historial de pagos recibidos, que es justo lo que hace falta cobrando a mano.
- **Renovar antes de tiempo encadena** con el periodo vigente en vez de empezar
  hoy: el cliente no pierde los días que ya pagó. Cambiar de plan sí arranca hoy.
- El periodo termina al **final del día local**, no a la hora exacta de la compra.
- `subscriptions:expire` corre a diario (03:30) y devuelve al plan `free` a quien
  se le venció. No degrada si ya hay otro periodo encadenado por delante.
- Sin suscripción vigente = plan gratuito.
- **El registro abre una prueba gratis de Pro por 14 días**
  (`SubscriptionService::iniciarPrueba`): suscripción `trialing`, `is_trial`,
  importe cero. No sale en el libro de pagos ni en el ingreso recurrente de la
  plataforma, `is_paid` es falso y `PlanRequestService` la compara contra el plan
  gratuito. Pagar Pro durante la prueba encadena tras ella. Sin plan `pro` activo
  el registro se queda en el gratuito sin fallar.

`GET /api/subscription` (solo admin) devuelve plan, estado, días restantes,
historial, uso de cada cupo, planes disponibles y solicitudes.

**Cambiar de plan cierra el periodo que reemplaza** (`cancelled`). Si quedara
activo, con dos periodos vivos que terminan el mismo día `vigente()` podía
devolver el viejo y la renovación no se encadenaba. Por lo mismo `cancel()` cierra
todos los periodos vivos, no solo el último.

### Solicitudes y panel de la plataforma

`POST /api/plan-requests` (admin) pide un plan; `DELETE` la cancela mientras esté
pendiente. La regla vive en `PlanRequestService`: plan del mismo tipo de cuenta,
mayor al actual o renovación del de pago, y una pendiente a la vez. La plazoleta
hace lo mismo en `/api/plazoleta/plan-requests`.

`/api/plataforma/*` (`PlatformAdmin` + `platform.scope`; login con 5 intentos por
minuto): `resumen`, `restaurantes` y `plazoletas` (lista, detalle, `POST …/plan`,
`PUT …/estado`), `solicitudes` (`aprobar`, `rechazar`), `planes` (crear, editar; los
dos gratuitos no se apagan) y `pagos`. Aprobar llama a `SubscriptionService::activate`
con el importe recibido; sin importe se guarda el precio del plan × periodos.
Cubierto por `tests/Feature/PlataformaTest.php`.

## Convenciones del código

- Controladores API en `App\Http\Controllers\Api`, retornan `JsonResponse`.
- Validación inline con `$request->validate([...])` en sintaxis de array
  (`['required', 'in:a,b']`); no hay Form Requests.
- Respuestas: `201` al crear, `204` al borrar, `403` en cross-tenant, `422` en regla de
  negocio violada, con `message` en español.
- Los mensajes de error y los comentarios del código están **en español**; el código
  (nombres de variables, métodos) en inglés. Mantener esa mezcla.
- Los API Resources solo se usan en Order, OrderItem, Product, Table y el dashboard
  financiero; el resto de controladores devuelve el modelo directo.
- Operaciones multi-tabla dentro de `DB::transaction()` (ver `OrderController@store`).

## Seeders de desarrollo

Restaurante `el-rincon-de-prueba` (plan pro), zona "Salón Principal" con 8 mesas, menú demo.
Usuarios, todos con contraseña `password`:
`admin@test.com`, `mozo@test.com`, `cocina@test.com`, `caja@test.com`.

---

## Estado

Los 27 controladores están implementados. Cobertura: **525 tests, 2200 aserciones**
(`php artisan test`). Verificado además por HTTP contra MySQL real.

| Módulo | Estado |
|---|---|
| Migraciones (48), modelos (31), seeders | ✅ |
| Plazoleta, fases 1 a 3: cuentas, código, mesas y sala compartidas, carta del lote y pedidos por local | ✅ |
| Alta de restaurantes + auth + roles + aislamiento | ✅ |
| Pedidos, mesas, menú público por QR | ✅ |
| Pedidos sin conexión sin duplicar (`client_uuid`) | ✅ |
| Rechazo de platos y opciones agotados en las tres altas | ✅ |
| Código de mesa, llamar al mesero y pedir la cuenta | ✅ |
| Menú: categorías, productos (con imagen), grupos de adicionales, zonas | ✅ |
| Clientes, usuarios, configuración | ✅ |
| Inventario: ingredientes, recetas, movimientos, alertas | ✅ |
| Merma en un toque (`POST /products/{id}/waste`, `GET /inventory/waste`) | ✅ |
| Compras sugeridas, margen en rojo, lotes con vencimiento (FEFO) | ✅ |
| Caja por turno con cierre ciego | ✅ |
| Carga de la cocina y menú exprés | ✅ |
| Dividir un plato compartido | ✅ |
| Carta desde foto con Claude (Pro, tope mensual) | ✅ con HTTP simulado; falta la clave real |
| Recuperar la contraseña por correo | ✅ falta configurar el SMTP real |
| Propina voluntaria al cobrar | ✅ |
| Pagos y cierre de pedido (`OrderService`) | ✅ |
| Reportes y módulo financiero | ✅ |
| Resumen diario (job + comando + schedule) | ✅ |
| Límites y funciones de plan (`PlanService` + `EnsurePlanFeature`) | ✅ |
| Suscripciones con cobro manual | ✅ |
| Planes de plazoleta, solicitudes de plan y panel de la plataforma | ✅ |
| WebSockets con Reverb | ✅ verificado en vivo |
| Bot de WhatsApp, adicionales incluidos | ✅ con `Http::fake`; falta probar contra Meta |
| Documentación OpenAPI (`/docs/api`) | ✅ |

### Pendiente antes de producción

Decidido con el cliente; el orden refleja lo que bloquea de verdad.

**Al desplegar (no bloquea el frontend):**

- **Supervisar el worker y el cron.** Sin `queue:work` vivo no se emite ningún
  evento en tiempo real y la cocina deja de recibir pedidos **en silencio**. Hace
  falta Supervisor o systemd que lo reinicie, y una entrada de cron que ejecute
  `php artisan schedule:run` cada minuto para el resumen diario y el vencimiento
  de suscripciones. Es el punto de fallo más silencioso de todo el sistema.
- **Imágenes en disco local.** Van por `storage:link`. Sirve en Hostinger con una
  sola instancia; con varias hay que mover el disco a S3 o equivalente.
- **Clave de Claude para la carta desde foto.** Sin `ANTHROPIC_API_KEY` la
  función sale como no activada. Nunca se ha probado contra la API real: la
  primera foto de verdad es la prueba.
- **Credenciales de WhatsApp.** El bot está construido y probado con `Http::fake`,
  pero nunca habló con Meta. Hace falta cuenta de WhatsApp Business, un número
  dedicado y exponer el webhook por HTTPS para el handshake.
  **Coste:** la Cloud API no cobra por acceso ni por los mensajes que el bot
  envía, porque todos caen dentro de la ventana de atención de 24 h que abre el
  cliente al escribir. Solo se pagan plantillas enviadas fuera de esa ventana,
  que el diseño actual no usa. Reconfirmar tarifas antes de lanzar.

**Aplazado a una 2.0:**

- **Pasarela de pago.** El cobro es manual a propósito (ver Suscripciones).

**Menores:**

- El bot solo procesa texto: audio, imágenes y ubicación aún no.
- El enum `orders.status` incluye `paid`, que ninguna transición usa: el pago
  cierra directamente a `closed`.
- **Sanctum `guard => ['web']`** en `config/sanctum.php` con auth por token
  Bearer. Funciona por el fallback, pero merece revisión si aparece
  comportamiento raro de sesión.

### Bugs corregidos que conviene no reintroducir

- `role:admin` no funcionaba: spatie estaba instalado pero `User` no usa `HasRoles`.
  Ahora el rol se resuelve contra la columna `users.role`.
- **El login estaba roto por completo**: faltaba el trait `HasApiTokens` en `User`, así que
  `createToken()` no existía. Solo se detecta ejecutando la API, no leyendo el código.
- `storeFromQr` reventaba con 500 al llamar `$request->user()->id` en una ruta pública.
- `orders.type` validaba `takeaway`, que no está en el enum (ahora `counter`).
- `tables.status` validaba `unavailable` en vez de `disabled`, y `number` como entero
  pese a ser `string(20)`.
- `$fillable` de `Plan` y `Restaurant` no coincidía con sus migraciones: el seeder perdía
  `whatsapp_number`, `city` y `country` en silencio.
- `daily_summaries.date` se guardaba como datetime y el job duplicaba filas al reprocesar.
- Las métricas de "hoy" del dashboard salían siempre en 0: leían de `daily_summaries`,
  que solo cubre días ya cerrados.
- Los costos fijos `daily` se sumaban como si fueran mensuales en el punto de equilibrio,
  y `biweekly`/`quarterly`/`yearly` eran ramas muertas fuera del enum.
- `InventoryService` no respetaba el plan, no bloqueaba la fila al descontar y nunca
  emitía `LowStockAlert`.
- Desactivar un usuario no revocaba sus tokens: seguía entrando con el que ya tenía.
- `product_ingredients` no estaba expuesta por ninguna ruta, así que el inventario no
  tenía recetas que descontar.
