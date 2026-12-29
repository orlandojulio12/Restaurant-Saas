# CLAUDE.md — Restaurante Dinámico (SaaS)

SaaS multi-restaurante: gestión de menú, mesas con QR, pedidos en tiempo real,
pagos, inventario por ingredientes, reportes, módulo financiero y bot de WhatsApp.

Dos proyectos, cada uno con su propio CLAUDE.md más detallado:

| Carpeta | Qué es | Documentación |
|---|---|---|
| `restaurant-api/` | API en Laravel 12 | [CLAUDE.md](restaurant-api/CLAUDE.md) |
| `restaurant-front/` | Panel en React 19 | [CLAUDE.md](restaurant-front/CLAUDE.md) |

**Empieza por el CLAUDE.md de la carpeta en la que vayas a trabajar.** Este archivo
solo cubre lo que afecta a las dos a la vez.

## Levantar el entorno

Hacen falta varios procesos a la vez. En desarrollo, como mínimo:

```bash
php artisan serve
```

```bash
npm run dev
```

Y si vas a tocar tiempo real, dos más en `restaurant-api/`:

```bash
php artisan reverb:start
```

```bash
php artisan queue:work
```

**Sin `queue:work` no se emite ningún evento.** Los eventos implementan
`ShouldBroadcast` con cola en base de datos, así que se acumulan en la tabla `jobs`
en silencio: la cocina deja de recibir pedidos sin ningún error visible. Es el
punto de fallo más silencioso del sistema.

El frontend proxea `/api` y `/storage` al 8000, así que no hay CORS que configurar
en desarrollo.

Usuarios sembrados, todos con contraseña `password`:
`admin@test.com`, `mozo@test.com`, `cocina@test.com`, `caja@test.com`.

## Lo que cruza las dos capas

**Los tipos del frontend son un espejo escrito a mano de los API Resources.** No se
generan solos. Al cambiar un Resource, un enum o un código de error en Laravel, hay
que actualizar `restaurant-front/src/api/tipos.ts`. La mayoría de los fallos entre
capas han salido de suponer la forma de una respuesta en vez de leerla.

**El `restaurant_id` nunca viaja en la petición.** El backend lo deduce del token
vía el middleware `restaurant.scope`. Cualquier endpoint nuevo debe leerlo de ahí y
filtrar por él; cualquier llamada nueva del frontend no debe mandarlo.

**Las fechas se calculan en la zona del restaurante, no en UTC ni en la del
navegador.** El backend usa `Restaurant::localNow()` y `dayBoundsUtc()`; el frontend
fija la zona al abrir sesión. Romper esto desplaza el corte del día cinco horas y
las ventas de la noche caen en el día siguiente.

**Los estados del pedido son un contrato compartido.** La máquina de estados vive en
`OrderController::TRANSITIONS` y el frontend la replica en `lib/formato.ts` solo
para no ofrecer botones que darían 422. Al añadir un estado hay que tocar ambos, más
`Order::ACTIVOS`. Lo mismo con los tipos: `TIPOS` en `formato.ts` es un
`Record<TipoPedido, string>`, así que ampliar el enum rompe la compilación hasta
que se le pone etiqueta — que es justo lo que debe pasar.

**La mesa es la cuenta, no el pedido.** Con el QR cada comensal manda el suyo, así
que una mesa acumula varios `orders` a la vez. Cualquier pantalla que muestre "lo
que debe la mesa" tiene que sumar sus pedidos activos (`active_total` en
`TableResource`), no leer uno. Y cobrar va por `POST /payments/table/{table}`, que
los cierra todos juntos — o solo los `order_ids` que se le pasen, que es como se
cobra a un comensal suelto. Ver *La mesa es la cuenta compartida* en el CLAUDE.md
del backend.

**Para pedir hace falta el código de la mesa, no solo el QR.** El primero que escanea
la abre y recibe 4 cifras; los demás las escriben, y con ellas se pide, se ve la
cuenta y se llama al mesero o se pide la cuenta. La carta se ojea sin código. Se
apaga con el ajuste `qr_table_code`. Ver *El código de la mesa y los avisos*.

**El reparto por comensal se calcula en un solo sitio.** `Order::repartoPorComensal()`
manda, y el frontend lo replica en `Cobrar.tsx` solo porque ahí los pedidos llegan
por otra ruta (`/tables/{id}/orders`). Si cambia la regla —cómo se normaliza el
nombre, qué pasa con los pedidos sin nombre, en qué orden salen— hay que tocar los
dos. Ya pasó una vez: el panel agrupaba sobre una lista en orden `latest()` y
mostraba "luis" donde la carta mostraba "Luis".

**La carta pública lleva la marca del restaurante, no la del producto.** El hex de
`restaurants.brand_color` se convierte en la paleta entera en `lib/paleta.ts` y se
inyecta como variables CSS sobre el contenedor de la carta: `bg-marca-600` ya es
`var(--color-marca-600)`, así que recolorear no toca una sola clase. La cabecera usa
el hex exacto que eligieron —un peso derivado convertiría un amarillo de marca en
oliva— y el color del texto encima **se decide midiendo contraste**, nunca dando por
hecho que la marca es oscura.

**Sin conexión se ve y se piden platos, nada más.** El panel y la carta abren con
lo último que cargaron y el mesero toma pedidos que quedan en cola en el móvil;
cobrar y cambiar estados esperan a la señal. Cada pedido de la cola lleva un
`client_uuid` y el backend devuelve el mismo pedido si llega dos veces. Ver
*Sin conexión* en el CLAUDE.md del panel.

## La plazoleta

Un lote donde varios locales independientes comparten las mesas. Cada local sigue
siendo **un restaurante de siempre**, con su menú, su personal, sus ventas y su
plan; lo único que lo distingue es `restaurants.food_court_id`. Las mesas
compartidas cuelgan de la plazoleta (`tables.food_court_id`) y no de un local: una
mesa tiene uno de los dos dueños, nunca ambos.

**El administrador del lote no es un usuario de restaurante.** Es otro modelo
(`FoodCourtAdmin`), con otro token de Sanctum, otras rutas (`/api/plazoleta`) y
otro panel (`/plazoleta`). No ve ventas, pedidos ni caja de nadie. Como
`auth:sanctum` acepta el token de cualquier modelo, **`restaurant.scope` rechaza
con 403 todo lo que no sea un `User`**: ese token no tiene `restaurant_id`, y el
nulo que inyectaría coincidiría con el de las mesas compartidas.
`food_court.scope` hace lo mismo al revés.

Un local entra escribiendo el código del lote al registrarse (o abriendo
`/registro?codigo=…`), y hereda su moneda y zona horaria, que ya no puede cambiar.

**El lote tiene su propio plan**, aparte del de cada local (`plans.audience =
food_court`, `food_courts.plan_id`; nulo = `plazoleta_free`). Limita cuántos locales
se unen (`max_locals`, se comprueba al registrarse con el código) y cuántas mesas
compartidas hay (`max_shared_tables`). Lo de cada cocina lo paga cada local.

**Hechas las tres fases**: cuentas, códigos, mesas compartidas con sus QR, el
panel del lote, la sala compartida en Mesas de cada local y la carta del lote.
En la sala cada local ve la ocupación y los avisos de todas las mesas del lote,
pero **solo sus propios pedidos y totales**; `TableStatusUpdated` de una mesa
compartida se emite al canal de cada local del lote.

**La carta del lote** (`/p/{lote}?mesa=…`) lista los locales y abre la carta de
cada uno con su marca; el carrito es uno solo para todos. Al enviar
(`POST /orders/lote`) el backend lo parte en **un pedido por local**: cada cocina
recibe lo suyo y **cada caja cobra solo lo suyo**, mientras el comensal ve una
cuenta de mesa con todo. Las reglas son del lote, no de cada local: código de
mesa (`table_code_required`), confirmación del mesero (`waiter_confirm`) y
pedidos cruzados (`staff_cross_orders`: el mesero de un local toma un pedido para
otro, que es de ese otro y no lleva su usuario).

## La plataforma (super admin)

Tercera cuenta, la del dueño de Talva: `PlatformAdmin`, rutas `/api/plataforma`
con `platform.scope` y panel `/plataforma`. Ve restaurantes y plazoletas, su plan,
su uso y quién los administra —**nunca sus ventas ni pedidos**—; cambia planes,
suspende cuentas (`is_active`; 403 `restaurant_suspended` / `food_court_suspended`),
edita precios y límites, y lleva el libro de pagos.

**Todo restaurante nuevo arranca probando Pro 14 días** (`SubscriptionService::iniciarPrueba`):
una suscripción `trialing` con `is_trial` e importe cero, que no cuenta como pago
ni como ingreso. Al vencer cae al gratuito como cualquier periodo. Mientras dura,
`PlanRequestService` compara contra el plan gratuito, así que se puede pedir el
Básico aunque cueste menos que lo que se está probando.

**No hay pasarela.** El cliente pide un plan desde su panel (`plan_requests`), paga
por fuera y la plataforma aprueba: aprobar es lo que activa el plan y registra el
importe en `subscriptions.amount`. Una solicitud pendiente a la vez, y solo hacia
un plan mayor o renovando el de pago.

**No hay registro de esta cuenta por API.** Se crea en el servidor:

```bash
php artisan platform:admin tu@correo.com --name="Tu nombre"
```

En local, el sembrado crea `superadmin@test.com` / `password`; fuera de local, no.

## Estado

Backend y panel completos y verificados de punta a punta. **525 tests** en el
backend (`php artisan test`); el frontend no tiene tests automatizados todavía.

### Despliegue

`docker-compose.yml` en la raíz levanta todo: `web` (panel compilado + nginx,
que reenvía `/api`, `/storage` y el WebSocket `/app/`), `api` (FrankenPHP),
`reverb`, `worker`, `scheduler` y `db` (MySQL 8.4). Solo `web` necesita dominio.
Las variables están en `.env.deploy.example`; en Dokploy van en la pestaña
Environment del servicio Compose.

- **La API migra al arrancar**, y con `SEED_DEMO=true` siembra la demo solo si
  no hay usuarios. Los otros tres contenedores comparten imagen pero no migran.
- **El panel no lleva host ni puerto de Reverb dentro**: sin `VITE_REVERB_*` en
  el build, `lib/tiempoReal.ts` toma los de la página, porque nginx reenvía el
  WebSocket por el mismo dominio. Solo la clave pública entra en la imagen.
- Ningún servicio publica puertos en el servidor; Traefik entra por la red de
  Dokploy. El servidor de QA aloja otros proyectos.
- Migrar, revertir y volver a migrar contra MySQL 8.4 está verificado, igual que
  un pedido llegando a la cocina por WebSocket a través de nginx.

### Antes de producción

- **El worker y el cron ya van en el compose** (`restart: unless-stopped`). Fuera
  de Docker haría falta Supervisor o systemd para `queue:work` y `schedule:work`.
- **Correo saliente.** Recuperar la contraseña manda un correo; sin
  `MAIL_MAILER=smtp` se escribe en el log y no sale nada. Con Gmail basta una
  contraseña de aplicación en `MAIL_USERNAME` / `MAIL_PASSWORD`
  (`.env.deploy.example`); da unos 500 correos al día.
- **HTTPS.** La app instalable y abrir sin señal necesitan el service worker, que
  el navegador solo acepta en HTTPS o `localhost`. Por HTTP (el QA de ahora) la
  cola de pedidos y lo guardado en el móvil sí funcionan, pero recargar sin señal
  no abre la app.
- **Clave de Claude.** La carta desde foto (solo Pro) llama a la API de Claude y
  la paga la plataforma: unos USD 0,15 por foto con Opus 5.6, con un tope de 10
  lecturas al mes por restaurante. Sin `ANTHROPIC_API_KEY` se apaga sola.
  **Hoy está apagada en el panel** (`CARTA_FOTO_ACTIVA` en `lib/cartaFoto.ts`,
  se anuncia como «próximamente») porque la cuenta de la API no tiene saldo.
- **Credenciales de WhatsApp.** El bot está construido y probado con `Http::fake`,
  pero nunca habló con Meta. El uso previsto —responder dentro de la ventana de 24 h
  que abre el cliente— no tiene coste; solo se pagan plantillas fuera de esa
  ventana, que el diseño actual no usa.
- **Imágenes en disco local.** Van por `storage:link`. Sirve con una sola instancia;
  con varias hay que mover el disco a S3 o equivalente.

### Aplazado a una 2.0

Pasarela de pago
—el cobro es manual a propósito— y que el bot procese audio, imágenes y ubicación.
