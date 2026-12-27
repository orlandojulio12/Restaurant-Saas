# Plazoleta: varios locales, una mesa, un mesero

**Fecha:** 2026-12-27
**Rama:** `plazoleta`, sale de `codigo-mesa` (PR #1). Se apoya en el código de
mesa, llamar al mesero y pedir la cuenta, así que el PR #1 tiene que entrar en
`main` antes que esto.

## Por qué

En una plazoleta (ejemplo real: El Lote) hay varios locales independientes
—una hamburguesería, una pizzería, una carnicería, una heladería— que comparten
las mesas. La mesera es empleada de un local, pero atiende la mesa entera: le
trae al grupo las cartas de todos, lleva cada pedido al local que le toca y
cobra todo, en efectivo (y luego reparte la plata) o diciendo "tanto a este
local, a este Nequi; tanto a este otro".

Un 25 de diciembre con el lugar lleno, eso significó 10-15 minutos esperando la
carta, otros 10-15 esperando que tomaran el pedido, y levantarse a buscar a la
mesera para pagar. Con el local vacío, anotar a mano alcanza; lleno, la
plataforma es una necesidad, no un lujo. La meta: llegar a las 8 y haber salido
a las 9.

## Metas

- El administrador del lote crea la plazoleta, sus mesas y sus QR.
- Los locales se unen con un código de plazoleta y nacen dentro de ella.
- El comensal escanea el QR de su mesa, ve la lista de locales, entra a cada
  uno (con su carta, su marca y su información) y arma **un solo carrito** con
  platos de varios locales.
- Cualquier mesero de cualquier local de la plazoleta ve todas las mesas,
  confirma pedidos, atiende avisos y cobra.
- Cada cocina recibe solo lo suyo.
- La cuenta sale separada por local, con los datos de pago de cada uno.
- Cada local conserva su caja, su inventario y sus reportes, y solo ve lo suyo.
- El efectivo que cobra un mesero de otro local queda registrado como "por
  entregar" hasta que el local lo recibe.

## No-metas (por ahora)

- Que un restaurante independiente que ya existe se "mude" a una plazoleta.
  Abre un local nuevo dentro de ella. Una sede aparte es otra cuenta normal.
- Zonas dentro de la plazoleta.
- Reportes consolidados del lote, o que el administrador vea ventas o caja de
  los locales.
- Cobro de la suscripción: queda como hoy (cada local con su plan). Si el lote
  paga por todos es una decisión comercial que se toma después; el esquema la
  admite.
- Pasarela de pago. El cobro sigue siendo manual.
- Horarios de apertura por local.

## Anti-metas

- **Enredar lo que ya funciona.** Si un restaurante suelto se comporta distinto
  después de esto, algo salió mal. La cocina, la caja, el inventario y los
  reportes de un local no deberían enterarse de que existe la plazoleta.
- **Que un local vea lo de otro.** Pedidos, ventas, caja e inventario de cada
  local siguen aislados. Lo único compartido es la mesa y lo que la mesa debe.
- **Que el mesero tenga que adivinar.** Si tiene que preguntar "¿esto de qué
  local era?", el diseño falló.

## Enfoques considerados

1. **La plazoleta como capa encima de restaurantes normales (elegido).** Cada
   local de plazoleta es una fila de `restaurants` con `food_court_id`. Las
   mesas son de la plazoleta. El carrito se parte en un pedido por local al
   enviarse. Todo lo que hoy cuelga de `restaurant_id` (cocina, caja,
   inventario, reportes) sigue funcionando sin tocarse, porque cada pedido
   sigue siendo de un solo local.
2. **Un pedido con platos de varios locales** (cada `order_item` con su
   restaurante). Descartado: reportes, inventario, caja y pagos dan por hecho
   que un pedido es de un solo local; habría que reescribirlos.
3. **Cada local con su propia "Mesa 5" y el QR repartiendo.** Descartado: la
   mesa deja de ser una cuenta, el mesero vería la misma mesa cuatro veces y el
   código de mesa habría que sincronizarlo entre locales.

Variante pedida por el dueño del producto y adoptada: los locales **nacen
dentro** de la plazoleta (se registran con el código) en vez de vincular
restaurantes existentes. Así una sede independiente nunca se mezcla con un
local de plazoleta. Hacer los locales de plazoleta como algo distinto a un
restaurante obligaría a construir dos veces carta, cocina y caja.

## Modelo de datos

### `food_courts` (nueva)

| Columna | Notas |
|---|---|
| `id` | |
| `name` | "El Lote" |
| `slug` | único; va en la URL pública y en los QR |
| `join_code` | único, legible (p. ej. `LOTE-4821`); se puede regenerar |
| `logo_url`, `brand_color`, `cover_url` | marca de la portada de la plazoleta |
| `address`, `city`, `country`, `currency`, `timezone` | los locales heredan moneda y zona al registrarse, y no pueden diferir de la plazoleta: una mesa no puede sumar pesos con dólares |
| `table_code_required` | bool, default true. Equivale a `qr_table_code` para las mesas de la plazoleta |
| `waiter_confirm` | bool, default true. Equivale a `qr_confirm` |
| `staff_cross_orders` | bool, default true. Los meseros pueden tomar a mano pedidos de cualquier local (ver *Pedido a mano*) |
| `is_active` | |
| timestamps | |

### `food_court_admins` (nueva)

Cuenta del administrador del lote. **Modelo aparte de `users`** a propósito:
`users.restaurant_id` es obligatorio y todo el grupo protegido de la API lo
deduce de ahí (`restaurant.scope`). Sanctum admite varios modelos con tokens.

**Ojo: el modelo aparte no basta para aislarlo.** `auth:sanctum` acepta el
token de cualquier modelo, y `RestaurantScope` mezclaría `restaurant_id = null`.
Como una mesa de plazoleta también tiene `restaurant_id` nulo, comprobaciones
como `abort_if($table->restaurant_id !== $restaurantId, 403)` pasarían, y el
administrador podría leer pedidos de todos los locales por las rutas actuales.
Por eso:

- `restaurant.scope` rechaza (403) cualquier token que no sea de un `User`.
- Las rutas del administrador van en su propio grupo con un middleware que
  exige un `FoodCourtAdmin` y deduce su `food_court_id`, igual que
  `restaurant.scope` hace con el restaurante.
- Las comprobaciones de mesa existentes pasan a la regla única de
  autorización (ver *Cuentas y acceso*) en vez de comparar `restaurant_id`
  a pelo, para que un nulo nunca coincida con otro nulo.

Columnas: `id`, `food_court_id`, `name`, `email` (único global), `password`,
`is_active`, `last_login_at`, timestamps.

### Cambios en tablas existentes

- `restaurants.food_court_id` — nullable, FK. Nulo = restaurante suelto (todo
  como hoy).
- `restaurants.payment_info` — JSON nullable: lista de cuentas para recibir
  transferencias, cada una `{method: nequi|daviplata|bancolombia|transfer,
  number, holder}`. Sirve también a los restaurantes sueltos (la carta puede
  mostrarlo al pedir la cuenta).
- `tables.restaurant_id` pasa a nullable y se agrega `tables.food_court_id`
  nullable. **Exactamente uno** de los dos tiene valor (validado en el modelo
  y con un check donde el motor lo soporte). Se agrega
  `unique(food_court_id, number)`. Los QR siguen siendo únicos globalmente.
- `payments.handed_over_at` — nullable. Solo aplica a efectivo cobrado por
  alguien de otro local (`cashier_id` de un usuario cuyo `restaurant_id` no es
  el del pago): nulo = "por entregar"; con fecha = el local lo recibió. Para
  los demás pagos queda nulo y no significa nada (ver *Por entregar*).
- `payments.handed_over_by` — nullable FK a `users`: quién del local confirmó
  que recibió la plata.

`orders.table_id` no cambia: un pedido de un local apunta a una mesa de la
plazoleta. `orders.restaurant_id` sigue siendo el local, siempre.

### Lo que esto implica

"Lo que debe la mesa" en una mesa de plazoleta = pedidos activos de **todos**
los locales con ese `table_id`. En una mesa de restaurante suelto, todo igual
que hoy.

## Cuentas y acceso

| Quién | Cómo entra | Qué ve |
|---|---|---|
| Administrador del lote | `/plazoleta/entrar` (login propio) | Su plazoleta: locales, mesas, QR, código, ajustes, la sala en vivo (solo lectura). **Nada de dinero ni pedidos detallados.** |
| Dueño/admin de un local | login de siempre | Su local, como hoy. Ajustes de su local incluyen sus datos de pago. No crea mesas (son de la plazoleta). |
| Mesero, caja de un local | login de siempre | Su local como hoy, **más** la sala compartida de la plazoleta: todas sus mesas, avisos, pedidos por confirmar y cobro de cualquier mesa. |
| Cocina de un local | login de siempre | Solo sus pedidos, como hoy. |

Regla de autorización nueva, en un solo sitio (p. ej. un método
`User::puedeAtenderMesa(RestaurantTable)`): un usuario de local puede operar una
mesa si la mesa es de su restaurante, **o** si la mesa es de una plazoleta y su
restaurante pertenece a esa plazoleta. Rol: `admin`, `waiter` o `cashier`
(cocina no opera mesas).

## Alta y vínculo

1. **Registrar plazoleta:** formulario público nuevo, con su propio cupo
   (prefijo aparte, p. ej. `registro-plazoleta`). El registro de locales con
   código también necesita un cupo más holgado que `3,60`: varios locales
   pueden registrarse el mismo día desde el wifi del lote. Crea `food_courts`,
   genera `slug` y `join_code`, crea el `food_court_admin` y devuelve token.
2. **Registrar un local dentro:** el registro de restaurante actual acepta un
   `food_court_code` opcional. Si viene y es válido, el restaurante se crea con
   `food_court_id`, hereda moneda y zona horaria, y queda con `mode = tables`
   sin mesas propias. Código inválido → 422 con mensaje claro.
3. **El administrador** ve la lista de locales, puede **sacar** uno y puede
   **regenerar** el código (el viejo deja de servir; los locales ya unidos no
   se ven afectados).
4. **Sacar un local** solo se permite si no tiene pedidos activos en mesas de la
   plazoleta (409 si los tiene). Al salir, `food_court_id` queda nulo: el local
   pasa a ser un restaurante suelto, sin mesas, con su historial intacto.
5. Un restaurante suelto existente **no** puede unirse con el código (es la
   decisión de no mezclar). Si lo intenta desde ajustes, no hay opción para
   hacerlo.

## Recorrido del comensal

1. **El QR** de una mesa de plazoleta apunta a `/p/{slugPlazoleta}?mesa={qr}`
   (los de restaurante suelto siguen en `/m/{slug}?mesa={qr}`).
2. **Portada de la plazoleta:** nombre y marca del lote, número de mesa, y la
   lista de locales activos (logo, nombre, color). Si la plazoleta pide código
   de mesa, aplica la misma lógica del PR #1 (abrir mesa, unirse con código),
   ahora sobre la mesa de la plazoleta y con el ajuste de la plazoleta.
3. **Entrar a un local:** se ve su carta con su marca (la paleta de
   `lib/paleta.ts` se aplica por local, como hoy en `/m/{slug}`). Se reutiliza
   el componente de carta actual; lo nuevo es el carrito compartido.
4. **Carrito compartido:** el comensal agrega platos de varios locales; el
   carrito los agrupa por local con subtotal de cada uno. Se envía **una sola
   vez**, con un nombre de comensal.
5. **Al enviar:** una ruta nueva recibe el carrito completo, valida cada plato
   contra su local y, **en una sola transacción**, crea un pedido por local
   (mismo `table_id`, mismo `diner_name`). Si un plato falla, no se crea
   ninguno, y la respuesta dice cuál falló y de qué local. Falla si:
   - el producto no es de un local activo y abierto de esta plazoleta;
   - el producto no está disponible (`is_available`) — hoy `storeFromQr` no lo
     revisa, así que no basta con reutilizarlo;
   - un adicional no pertenece a ese producto y ese local — hoy
     `OrderService` carga los adicionales sin filtrar;
   - el local llegó al tope de pedidos diarios de su plan.
6. **"Lo que han pedido":** agrupado por local, con el estado de cada pedido
   ("Pizzería X: en preparación"). Llamar al mesero y pedir la cuenta
   funcionan igual que en el PR #1, sobre la mesa de la plazoleta.
7. **La cuenta:** total de la mesa y desglose por local, cada uno con sus datos
   de pago (`payment_info`). El reparto por comensal
   (`Order::repartoPorComensal`) sigue aplicando, cruzando locales.

## Recorrido del mesero

1. **Sala compartida:** en `Mesas.tsx`, si el restaurante del usuario es de una
   plazoleta, se muestran las mesas de la plazoleta (no hay mesas propias). La
   prioridad visual es la del PR #1 (Quiere pagar → Llama → Pide → estado).
   El estado de una mesa con pedidos de varios locales muestra lo más
   accionable: si algún pedido está **Listo**, la tarjeta lo dice y nombra el
   local ("Listo en Pizzería X"), porque es lo que el mesero va a recoger.
2. **Tiempo real:** un canal nuevo `food-court.{id}.tables` emite
   `TableStatusUpdated` para mesas de plazoleta. Lo pueden escuchar usuarios
   cuyo restaurante es de esa plazoleta y su administrador.
3. **Confirmar pedido:** una acción por mesa confirma **todas** las propuestas
   pendientes de esa mesa, de todos los locales, usando la transición existente
   (`proposed → pending`) para que cada cocina reciba su evento como hoy. El
   mesero ve antes qué va a qué local.
4. **Atender aviso / reiniciar código:** como en el PR #1, autorizados por la
   regla nueva.
5. **Detalle de la mesa:** pedidos agrupados por local, con estado de cada uno.
6. **Lo que puede hacer con el pedido de otro local:** confirmar, **rechazar
   una propuesta** (si no, un plato agotado bloquearía cobrar la mesa entera,
   porque hoy no se cobra con propuestas pendientes) y marcar **entregado**
   (si no, la tarjeta diría "Listo en X" hasta el pago). Cancelar un pedido ya
   confirmado queda solo para el local dueño, porque su cocina ya empezó.
7. **Tiempo real del estado de cocina:** hoy `TableStatusUpdated` no se emite
   cuando cambia el estado de un pedido. Para que "Listo en Pizzería X" llegue
   a la sala sin esperar al sondeo, el cambio de estado de un pedido en mesa de
   plazoleta debe emitir al canal de la plazoleta.

### Pedido a mano, de cualquier local

Como hace la mesera de El Lote: para quien no tiene celular, o para "un helado
más", cualquier mesero de la plazoleta puede armar desde el panel un pedido
con platos de **varios locales** para una mesa de la plazoleta.

- Pantalla del panel con la misma lógica que el carrito del comensal: elegir
  local, elegir platos, ver subtotales por local, enviar una vez.
- Se envía por una ruta autenticada que reutiliza el mismo servicio que parte
  el carrito del QR en un pedido por local, con las mismas validaciones
  (local abierto, disponible, adicionales, tope del plan) y en una sola
  transacción.
- Los pedidos que arma un mesero entran **confirmados** (`pending`), no como
  propuesta: el mesero es quien confirmaría.
- Se rige por un ajuste de la plazoleta, `staff_cross_orders` (default true).
  Otras plazoletas pueden tener reglas distintas; con el ajuste apagado, cada
  mesero solo puede pedir a su propio local desde esa pantalla.
- En "+ Nuevo pedido" y al tocar una mesa libre de plazoleta, el panel lleva a
  esta pantalla en vez de la de pedido de un solo local.

### Local abierto o cerrado

Cada local tiene un interruptor **"Abierto ahora"** que manejan su admin o su
caja. Un local cerrado sale en la portada como "Cerrado", su carta se puede
mirar pero no se le puede pedir. Así un mesero de otro local no confirma
pedidos para una cocina sin nadie.

## Cobro

1. Desde la mesa, el mesero (o caja) de cualquier local abre "Cobrar" y ve el
   desglose por local, y por comensal si se cobra a uno solo.
2. Elige qué se paga ahora (todo, un local, o los pedidos de un comensal) y el
   **método por local** — efectivo, o transferencia a la cuenta del local.
   Si el grupo paga con un solo billete que cubre varios locales, la pantalla
   calcula el cambio sobre el total en efectivo, pero lo que se guarda es **el
   monto de cada local**, sin cambio. El vuelto es del mesero con su propia
   plata; a cada local se le debe exactamente su parte.
3. Se crea **un `Payment` por pedido**, con `restaurant_id` del local dueño del
   pedido y `cashier_id` del usuario que cobró. Esto ya es como funciona
   `storeForTable`; lo nuevo es que el pedido y quien cobra pueden ser de
   locales distintos.
4. Cobrar cierra los pedidos con la lógica actual (inventario, estado, cierre
   de sesión de la mesa cuando ya no quedan pedidos).

### Por entregar

- Un pago **en efectivo** cuyo `cashier_id` es de otro local queda con
  `handed_over_at` nulo: el mesero tiene esa plata y se la debe al local.
- La caja de cada local ve una lista **"Cobros de la plazoleta por recibir"**:
  monto, mesa, quién cobró, hora. Al recibir la plata, marca "Recibido"
  (`handed_over_at`, `handed_over_by`).
- Cada mesero ve su propio "Llevo por entregar": cuánto le debe a cada local.
- Las transferencias van directo a la cuenta del local, así que no generan
  "por entregar". Lo mismo el efectivo que cobra alguien del mismo local.
- Los reportes de ventas del local cuentan el pago desde que se crea, entregado
  o no: la venta existió. El "por entregar" es control de caja, no de ventas.

## Lo que no cambia

- Un restaurante suelto (sin `food_court_id`) se comporta exactamente igual.
- `restaurant.scope`, el canal `restaurant.{id}.{scope}`, la cocina, los
  reportes, el inventario y el módulo financiero no se modifican.
- Cada pedido sigue siendo de un solo local.

## Lo que se toca de lo existente (y por qué)

- **`RestaurantTable`** y donde se lee `table->restaurant_id` (sobre todo
  `MesaSesion`, `TableStatusUpdated`, `TableResource`, `TableController`):
  una mesa puede ser de plazoleta. `MesaSesion` debe leer el ajuste de código
  de la plazoleta cuando corresponde.
- **`TableController@store`** rechaza crear mesas en un local de plazoleta.
- **`PaymentController@storeForTable`** y **`TableController@activeOrders`**:
  hoy filtran por el restaurante del usuario. Para mesas de plazoleta se usan
  las rutas nuevas de plazoleta; las actuales siguen intactas para mesas
  propias.
- **`OrderService::create`** marca la mesa ocupada filtrando por
  `restaurant_id` del local, así que una mesa de plazoleta nunca quedaría
  ocupada. **`MenuController`** y **`OrderController::storeFromQr`** también
  buscan la mesa por restaurante.
- **Registro** (`AuthController@register`): `food_court_code` opcional. En el
  frontend, la pantalla de registro **solo existe en el rediseño visual sin
  commitear** (`features/auth/Registro.tsx`, ruta `/registro` en `App.tsx`).
  En `main` y en esta rama, `Entrar.tsx` enlaza a `/registro` y no hay ruta.
  Hay que commitear el rediseño antes, o la fase 1 tendrá que construir esa
  pantalla.
- **Ajustes del local:** editar `payment_info`; esconder lo que no aplica
  (crear mesas, `qr_table_code`, `qr_confirm`) si es de plazoleta.
- **`tipos.ts`:** espejo de todo lo nuevo, a mano, como siempre.

## Bordes que hay que cubrir

- Un local se desactiva o sale con la mesa abierta: no puede salir con pedidos
  activos; si se desactiva, desaparece de la portada pero sus pedidos ya hechos
  se siguen viendo y cobrando.
- Carrito con un plato de un local que se desactivó mientras el comensal elegía:
  falla todo el envío con mensaje claro, nada a medias.
- Dos meseros confirman o cobran la misma mesa a la vez: la segunda acción no
  debe duplicar. **Hoy no está protegido:** `storeForTable` lee los pedidos
  sin cobrar fuera de la transacción y sin bloqueo, y `payments.order_id` no es
  único. La ruta nueva de cobro bloquea los pedidos (`lockForUpdate`) dentro de
  la transacción, y se agrega un índice único a `payments.order_id`, lo que
  protege también el cobro de restaurantes sueltos.
- El código de plazoleta se filtra: el administrador lo regenera y saca al
  local indebido.
- Comensal con el QR de una mesa de plazoleta intentando pedir a un local de
  **otra** plazoleta o a un restaurante suelto: rechazado (cada plato se valida
  contra los locales de la plazoleta de esa mesa).

## Fases sugeridas

El plan puede partirlo así; cada fase deja algo probable de punta a punta:

1. Plazoleta, su administrador, registro de local con código, mesas y QR de la
   plazoleta, panel del administrador.
2. Carta pública de la plazoleta y carrito compartido que se parte por local.
3. Sala compartida para meseros: canal, confirmar, avisos, detalle por local,
   y el pedido a mano de varios locales.
4. Cuenta por local con datos de pago, cobro cruzado y "por entregar".

## Decisiones que tomé yo (corregibles)

- Admin del lote como modelo aparte (`food_court_admins`), no un rol en `users`.
- Moneda y zona horaria de los locales fijadas por la plazoleta.
- Los ajustes de código de mesa y confirmación del mesero son de la plazoleta,
  no de cada local, porque la mesa es una sola.
- Confirmar una mesa confirma las propuestas de todos sus locales de una vez.
- Efectivo cobrado por otro local = "por entregar" hasta que el local lo marca.
- El administrador no ve dinero de los locales.
- `payment_info` se agrega a todos los restaurantes, no solo a los de plazoleta.
- Un mesero de cualquier local puede rechazar propuestas y marcar entregado en
  pedidos de otros locales; cancelar lo confirmado es solo del local dueño.
- Interruptor "Abierto ahora" por local.
- El pedido a mano de cualquier local es un ajuste de la plazoleta
  (`staff_cross_orders`, encendido por defecto), porque otras plazoletas pueden
  funcionar distinto. Lo que arma un mesero entra ya confirmado.
- Con un pago en efectivo que cubre varios locales, se guarda la parte de cada
  local sin cambio; el vuelto no se atribuye a ningún local.
- Un local que llegó al tope de su plan hace fallar el carrito entero, con
  mensaje que lo nombra.

## Queda a criterio de quien construya

- Formato exacto del `join_code` y del `slug` de la plazoleta.
- Diseño visual de la portada de la plazoleta y del panel del administrador,
  siguiendo el sistema visual actual.
- Nombres de rutas y componentes nuevos.
- Cómo se reutiliza el componente de carta actual dentro de la plazoleta.
