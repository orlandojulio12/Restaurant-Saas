# CLAUDE.md — Frontend (restaurant-front)

Panel React del SaaS de restaurantes. Cubre cuatro roles con necesidades muy
distintas y, además, la única pantalla que ve el cliente final: el menú del QR.

El backend está en `../restaurant-api`, con su propio CLAUDE.md.

## Stack

- **Vite 8 · React 19 · TypeScript** — `npm run dev` en el 5173
- **Tailwind 4** con tokens en `@theme` (`src/index.css`), sin `tailwind.config.js`
- **TanStack Query 5** para el estado del servidor; no hay Redux ni Zustand
- **React Router 7**
- **axios** con cuatro clientes: el del restaurante, el público, el de la plazoleta y el de la plataforma
- **qrcode** para la hoja de códigos imprimibles

El proxy de Vite manda `/api` y `/storage` al 8000, así que en desarrollo no hay
CORS que pelear. Hacen falta los dos servidores a la vez.

## Estructura

```
src/
├── api/          cliente, tipos y llamadas por dominio
├── components/   Layout, ui.tsx (piezas compartidas), FotoProducto
├── features/     una carpeta por dominio
│   ├── auth/     sesión, login
│   ├── mesas/    plano de sala
│   ├── pedidos/  lista, alta, detalle, cobro
│   ├── cocina/   tablero, canal de Reverb
│   ├── menu/     categorías, productos, adicionales
│   ├── inventario/ ingredientes, movimientos, recetas
│   ├── reportes/ · finanzas/ · clientes/ · ajustes/ · inicio/
│   ├── plazoleta/ panel del administrador del lote — sesión aparte
│   ├── plataforma/ panel de Talva (super admin) — tercera sesión
│   └── publico/  menú del QR — sin sesión
└── lib/          formato.ts (dinero, fechas, estados), paleta, tiempo real, aviso sonoro
```

## Los tipos son un espejo escrito a mano

`src/api/tipos.ts` refleja los API Resources del backend. No se generan solos, así
que **cuando toques un Resource en Laravel hay que actualizarlos aquí**.

Casi todos los fallos entre capas han salido de suponer la forma en vez de mirarla:
`elapsed_min` (no `minutes_elapsed`), la mesa no expone `zone_id`, el pedido no trae
`table_id` suelto. Antes de escribir un tipo, léelo del Resource.

Ojo con la paginación, que tiene **dos formas**:

- `/orders` devuelve `{ data, meta }` — es una colección de Resources → `PaginadoResource<T>`
- `/inventory/movements`, `/customers` devuelven los contadores en la raíz → `Paginado<T>`

## Reglas que atraviesan todo

**El `restaurant_id` no se envía nunca.** El backend lo deduce del token. Mandarlo
sería, además de inútil, una puerta a confundirse de inquilino.

**Las fechas se formatean en la zona del restaurante**, no en la del navegador.
`configurarZona()` se llama al abrir sesión y los helpers de `lib/formato.ts` la
aplican. Sin eso, un dueño mirando desde otro país vería las ventas de la noche
caer en el día siguiente.

**Los estados activos del pedido incluyen `proposed`.** Es el que arma el comensal
desde el QR y espera confirmación del mesero. Cualquier filtro de "pedidos en
curso" que lo olvide deja mesas ocupadas sin mostrar su pedido.

**Las rutas públicas están excluidas del interceptor de 401** (`RUTAS_PUBLICAS` en
`api/client.ts`). Sin eso, un token viejo en el móvil de un cliente lo expulsaba
del menú del QR a una pantalla de login que no le corresponde.

## Recuperar la contraseña (`features/auth`)

`/recuperar` pide el correo y `/restablecer?token=` elige la nueva; las dos van en
`RUTAS_PUBLICAS`, y `/restablecer` sin `SoloInvitados` porque el enlace se puede
abrir con otra sesión abierta. La primera no insinúa si la cuenta existe. Al
terminar se vuelve a `/entrar` con el correo puesto **por el estado del router, no
por la URL**, para que no quede en el historial.

## La plazoleta (`features/plazoleta`)

El panel del administrador del lote (`/plazoleta/…`: locales, mesas, QR y
ajustes). Es **otra cuenta**, no un rol más: tiene su cliente
(`clientePlazoleta.ts`), su token en `localStorage['rd_plazoleta_token']`, aparte
de `rd_token`, y su proveedor de sesión. Así una persona puede tener abiertas las
dos sin que se pisen, y por eso `/plazoleta` va en `RUTAS_PUBLICAS`: un token de
restaurante caducado no debe sacar de allí al del lote.

Reutiliza piezas de `ajustes`: `QrImprimibles` recibe las mesas y la URL (la
envuelven `QrDelLocal` y `QrPlazoleta`), y `PanelMarca` e `Interruptor` salen de
`PanelLocal.tsx`. Las imágenes del lote se suben como archivo y se quitan con
`remove_logo` / `remove_cover`, nunca mandando una URL.

**En el panel de un restaurante** manda `restaurante.food_court`. Si no es nulo:
Ajustes no tiene la pestaña de mesas ni los dos interruptores del QR, y no envía
`currency` ni `timezone` (el backend daría 422); Mesas muestra la sala
compartida del lote, con solo los pedidos de este local. En una mesa compartida,
`NuevoPedido` pregunta «¿Para qué local?» si el lote deja pedidos cruzados: la
carta del otro local sale de su `GET /menu/{slug}` público (`cartaComoMenu`),
cambiar de local vacía el carrito y al enviar se vuelve a Mesas, porque ese
pedido es del otro panel. `Registro` admite el código del lote y se prellena desde `?codigo=`,
que es el enlace que comparte el administrador.

## El plan del cliente (`components/plan/PanelPlan.tsx`)

Una sola pantalla para el restaurante (pestaña «Plan» de Ajustes, o
`/ajustes?seccion=plan`) y para el lote (`/plazoleta/plan`): recibe la API y la
clave de consulta, y muestra plan, uso de cada cupo, planes a la venta, la
solicitud en curso y los pagos. Solicitar no cobra nada: avisa a la plataforma.
Con `subscription.is_trial` dice «Prueba gratis hasta…», compara los planes
contra el gratuito (se puede pedir Básico o Pro) y saca la prueba de «Pagos
registrados».
Las características se escriben sin el bot de WhatsApp, que no se anuncia.

## La plataforma (`features/plataforma`)

El panel del dueño de Talva en `/plataforma`: resumen, solicitudes, cuentas,
planes y pagos. **Tercera sesión**, con su cliente (`clientePlataforma.ts`) y su
token (`rd_plataforma_token`), igual que la plazoleta; por eso `/plataforma` va en
`RUTAS_PUBLICAS`. No tiene registro: la cuenta se crea con `php artisan
platform:admin`.

Si la plataforma suspende un restaurante, el backend responde 403
`restaurant_suspended` y el interceptor de `api/client.ts` lo saca a
`/entrar?suspendido=1`, que lo explica.

## La carta del QR (`features/publico`)

La única pantalla que ve el cliente final, y la que más se aparta del resto.

**Es del restaurante, no del producto.** `lib/paleta.ts` deriva los once pesos de
`marca-*` del hex que eligió el administrador y los inyecta como variables CSS en
el contenedor de la carta. El cálculo va en OKLCH y no en HSL: bajar la luminosidad
en HSL apaga unos tonos mucho más que otros, y con restaurantes eligiendo colores
arbitrarios a algunos les saldría una carta descolorida. Se resuelve en JS y no con
`oklch(from …)` porque el público de esta pantalla es un móvil cualquiera.

Dos reglas de esa cabecera, las dos aprendidas midiendo:

- **La cabecera usa el hex exacto**, no un peso derivado. Un amarillo de marca al
  70 % de oscuridad es un verde oliva: correcto en OKLCH y sin nada que ver con lo
  que escogieron.
- **Nada de opacidad sobre el color de marca.** La jerarquía sale del tamaño y el
  peso. Con `opacity-75` la dirección del local daba 3.75 sobre terracota, y el chip
  de mesa con fondo translúcido 4.06 — los dos por debajo de AA, y peor cuanto más
  claro el color. El chip pasó a ser troquelado por eso.

**La barra de categorías señala, no filtra.** La carta se recorre entera como la
de papel; esconder el resto le quitaría al comensal lo que vino a ojear. La
sección activa se calcula en el propio scroll y no con `IntersectionObserver`:
hacía falta un listener igualmente para el final de la página, y sostener dos
mecanismos que pueden discrepar cuesta más que las cuatro lecturas de posición
que esto hace.

Dos trampas de todo scroll-spy, las dos encontradas midiendo y no mirando:

- **La última sección no se alcanza nunca.** Empieza más abajo de donde el
  scroll puede llegar —en el sembrado, en el píxel 1499 con un máximo de 1133—,
  así que su pestaña no se marca por mucho que se baje. Va como caso aparte:
  tocando fondo manda la última.
- **Sin emoji por categoría**, aunque el mockup los pedía. No hay campo que los
  guarde y adivinarlos por el nombre acierta con "Sopas" y falla con "Fritanga"
  o "Menú del día". Mismo criterio que `FotoProducto`: aquí hay que aguantar lo
  que escriba cada restaurante, no lo que luce en una maqueta de uno solo.

**La cuenta de la mesa es compartida.** Varios comensales piden desde sus propios
móviles a la misma mesa; `GET /menu/{slug}/mesa/{qr}` devuelve las rondas de todos
y se sondea cada 15 s con `refetchIntervalInBackground: false` — con la pantalla
apagada no hay nadie mirando y el móvil está en una mesa sin cargador. El carrito y
el nombre del comensal viven en `localStorage` por mesa (`useRecordado`), que
devuelve el par de `useState` **con actualizador funcional**: sin él, dos toques
seguidos en la carta pierden el segundo plato.

### El código de la mesa

**La carta se ojea sin código; el código solo guarda pedir, ver la cuenta y
llamar.** Por eso no hay pantalla de entrada: `CodigoMesa` sale dentro de la hoja
de la cuenta, o al tocar «Enviar», y al pasarla se vuelve donde se estaba. Quien ya
está dentro ve el código para pasárselo a su mesa (`AvisosMesa`, junto a «Llamar
al mesero» y «Pedir la cuenta»). El aviso vigente se lee del estado de la mesa y
no de este móvil, así que si llamó otro también sale como hecho.

El código guardado (`useRecordado`, por restaurante y mesa) tiene **tres
valores**, y la diferencia entre los dos vacíos es lo que importa:

- `null` — móvil recién llegado: abre la mesa solo, sin preguntar nada.
- cuatro cifras — está dentro.
- `''` — el que tenía dejó de valer (403). Sale «La cuenta de esta mesa se cerró»
  y **solo se reabre con un toque, nunca al recargar**. Si no, quien acaba de pagar
  y sigue con la carta en la mano volvería a ocupar la mesa sin querer.

Al recibir el 403 el código se borra en el acto: seguir sondeando con él gastaría
los intentos del grupo que está sentado ahora. Por lo mismo, un código rechazado o
un bloqueo no se reintentan.

`useCodigoMesa` manda el `POST …/abrir` como consulta y no desde un efecto: lanzado
dos veces, se respondería a sí mismo «esta mesa ya está abierta». Los errores se
leen con `falloDeMesa` (`clientePublico.ts`) porque **hay dos 429 distintos**: el
del código trae `error` y `retry_after`; el límite de peticiones llega pelado.

### La carta del lote (`CartaLote.tsx`, `/p/:slug`)

El QR de una mesa compartida de plazoleta. Primero la lista de locales con la
marca del lote; al tocar uno, `?local=` en la URL —para que el atrás del móvil
vuelva a la lista— y se monta **la misma `MenuPublico`** con la prop `lote`.

Con `lote`, `MenuPublico` cambia tres cosas y nada más:

- **La mesa es del lote.** Todo lo de la mesa (abrir, código, cuenta, avisos) va
  contra una `base`: `/menu/{local}` o `/lote/{lote}`. `useCodigoMesa`,
  `CodigoMesa` y `BotonesAviso` reciben esa base, no un slug.
- **El carrito, el nombre y el código van por el lote** (`carrito:lote:{lote}:{qr}`),
  así que se comparten entre locales. Cada línea guarda su `local` y el carrito
  lo muestra; la cuenta dice de qué local es cada ronda.
- **Se envía a `POST /orders/lote`**, que responde un pedido por local.

La lista lee ese mismo carrito de `localStorage` para ofrecer «Ver mi pedido»,
que entra al último local con `?ver=pedido` y el carrito abierto.

## Portada, movimiento y SEO

`/` sin sesión es la portada (`features/portada`): lo único del panel que un
buscador puede leer. Lo que afirma tiene que existir en la aplicación. **Los
precios salen de `GET /plans`**, que edita la plataforma; `PLANES` en
`Portada.tsx` es solo la copia de respaldo mientras cargan. El JSON-LD de
`index.html` es estático: si cambian los precios, hay que tocarlo a mano. El bot de WhatsApp no se anuncia
porque nunca ha hablado con Meta.

Las animaciones son **Animate UI** (`@animate-ui/react`, licencia MIT + Commons
Clause) sobre **Motion**. Los iconos animados de `components/iconos/` vienen de su
registro; los que no tiene salen de `lucide-react`. Todo va bajo
`<MotionConfig reducedMotion="user">`. Las listas del panel entran en cascada con
CSS (`main ul > li`), así que una pantalla nueva ya lo trae.

Cada pantalla se carga aparte (`lazy` en `App.tsx`). Es una SPA sin prerenderizado:
las etiquetas de `index.html` son estáticas, y `og:image` es una ruta relativa
hasta que haya dominio.

Con el panel del navegador oculto las animaciones se quedan a medias y parece que
faltan tarjetas: antes de dar algo por roto, `document.getAnimations()` y
`finish()`.

## Diseño

El sistema vive en `src/index.css`, dentro de `@theme`. Hay una skill de diseño
instalada en `.claude/skills/frontend-design`.

**Cuidado con las reglas base sin capa.** `h1, h2, h3` llevan `letter-spacing` en
`index.css` fuera de las capas de Tailwind, así que **ganan a `tracking-*`**, que sí
está dentro de una. Un rótulo con `tracking-[0.18em]` salía en `-0.231px`. En
titulares, el interletraje va en línea.

**La marca es Talva, y solo del producto.** Portada, entrada y armazón de los
dos paneles llevan Talva: verde `#1F3A32` (es `marca-600`), marfil de fondo,
logo en `components/marca/Talva.tsx` (geometría de `../marca/talva/svg/`) y la
identidad del local justo debajo (`LogoDelLocal`). **La carta del QR no**: va
envuelta en `.carta-del-local`, que devuelve la tipografía neutra, y su color sale
de `variablesDeCarta` —sin `brand_color`, el tomate de siempre, nunca el verde de
Talva—. Talva solo firma al pie con «Con tecnología de Talva».

**Sin fotos de platos en la portada ni en la entrada.** Son de los restaurantes y
no hay permiso para usarlas como publicidad, aunque sean las del local de prueba.

**Tipografía.** Inter en la interfaz, Manrope en titulares, cifras y botones
(`@fontsource-variable/*`, importadas en `index.css`), Instrument Serif solo en la
portada (importada en `Portada.tsx`). Se aplica por elemento (`h1`, `h2`, `h3`,
`.cifras`), no clase por clase, para que ninguna pantalla nueva se quede atrás.
Bricolage Grotesque queda solo para la carta.

**Elevación con significado**: `.alzado` para lo que responde al toque, `.flotante`
para lo que tapa la pantalla, plano para lo que solo agrupa.

**La comanda** (`.comanda`) es el elemento firma del producto: el tablero de cocina
son tickets de papel con borde troquelado y lomo de color según la espera. No es
decoración — papel claro sobre fondo oscuro se lee mejor a dos metros, y el troquel
deja contar comandas sin leerlas.

### El listón, que no es negociable

- **Contraste AA (4.5)** en todo texto. Se verifica midiendo, no a ojo: varios
  tonos que parecían bien daban 2.3. Cuidado con el papel de la comanda (`#fbf8f2`),
  que baja el contraste un par de décimas frente al blanco.
- **44 px mínimo** en cualquier cosa que se toque. Los enlaces de texto en prosa
  pueden conservar su tamaño visual ampliando el área con padding.
- **Sin desbordes horizontales** a 375 px.
- Foco visible y `prefers-reduced-motion` respetado (ya está en `index.css`).

## Cada rol ve lo suyo

`MENU` en `components/Layout.tsx` filtra por rol y por función de plan. No es
cosmético: un panel con ocho opciones irrelevantes obliga a leerlas todas.

En móvil caben cuatro entradas y el resto va tras **Más**. La lista no se recorta
nunca: hacerlo dejó en su día cuatro secciones inalcanzables en tablet.

El aterrizaje también depende del rol (`Aterrizaje` en `App.tsx`): el admin entra
al panel de inicio, quien atiende va a mesas, la cocina a su tablero.

## Cobro y merma

**La propina arranca en «Sin propina».** `Cobrar.tsx` ofrece el `tip_percent` del
restaurante (redondeado a la centena en pesos) u otro valor, pero no la da por
incluida: es del cliente. Se suma a lo que hay que cubrir y viaja como `tip`.
Con `tip_percent` en 0 la sección no aparece.

**La merma se registra en platos.** `FormMerma` abre por defecto en «Un plato»,
que descuenta su receta entera, y solo lista los productos con receta; el modo
ingrediente queda para lo que se daña en bodega. Inventario muestra la merma del
mes en dinero en la cabecera.

## Inventario, caja y cocina

- **Inventario** tiene cinco pestañas: Ingredientes, Compras (para 3/7/15 días,
  «Copiar lista» en texto para el proveedor), Márgenes, Vencimientos y
  Movimientos. Se llega a una directamente con `?seccion=`, que es como enlazan
  los avisos de Inicio; `Pestanas` desplaza la activa a la vista.
- **Una entrada pide precio y vencimiento, los dos opcionales.** El precio pasa a
  ser el costo del ingrediente; la fecha abre un lote que rota FEFO.
- **`/caja`** (admin y caja): abrir con base y cerrar contando. La pantalla **no
  muestra lo esperado hasta cerrar**, igual que el backend no lo manda.
- **Carga de la cocina**: chip en `/cocina` y aviso en Inicio (`AvisoCarga`), que
  es donde el admin enciende o apaga el menú exprés.
- **Dividir un plato** está en el detalle del pedido; la parte de cada uno se ve
  como «1/3» en el panel y en la cuenta de la carta.

## Sin conexión

El panel y la carta abren sin señal con lo último que cargaron, y el mesero
puede seguir tomando pedidos. **Cobrar y cambiar estados no**: hacerlo a ciegas
desde dos dispositivos cobraría dos veces la misma mesa. Sin internet los
dispositivos no se hablan, así que un pedido tomado sin señal llega a la cocina
al volver la conexión, y el aviso lo dice.

Tres piezas, cada una con su trabajo:

- **El service worker** (`vite-plugin-pwa` en `vite.config.ts`) guarda la app y
  las fotos de `/storage` ya vistas. No guarda datos. Solo funciona en HTTPS o
  `localhost`: en el QA por HTTP no se instala.
- **La caché de TanStack Query se guarda en `localStorage`**
  (`lib/persistencia.ts`, un día): solo sala, carta, pedidos y ajustes. Reportes,
  finanzas e inventario no, porque cifras viejas pasan por actuales. Salir la
  borra, y entrar con otro usuario en el mismo móvil también.
- **La cola de pedidos** (`lib/colaPedidos.ts`): `NuevoPedido` manda el pedido
  como una mutación con clave fija cuya función registra el cliente
  (`setMutationDefaults`), así que sobrevive a recargar o apagar el móvil y se
  reanuda al abrir (`reanudarCola`, porque `resumePausedMutations` se salta las
  que estaban reintentando). Lleva un `client_uuid` para que el reenvío no
  duplique; `crypto.randomUUID` no existe por HTTP y por eso va `nuevoUuid`. Un
  fallo de red se reintenta; un 422 se queda en `ColaPedidos` hasta descartarlo.
  Si es `agotado`, el aviso nombra lo que se acabó y pide tomarlo otra vez sin
  eso; en `NuevoPedido` y en la carta, ese error recarga la carta para que el
  plato salga «Agotado» (`esAgotado` en `lib/conexion.ts`).

**Saber si hay conexión** lo lleva `onlineManager` de TanStack, no
`navigator.onLine`: con el wifi del local encendido y el internet caído el
navegador dice que hay red. Una petición sin respuesta (o 502/504 del proxy)
llama a `marcarSinConexion` (`lib/conexion.ts`), que pausa consultas y cola y
sondea `/up` cada 10 s hasta que vuelva. `useEnLinea` lee de ahí.

**La sesión sin señal**: `SesionContext` recuerda la última validada
(`rd_sesion`). Si `/auth/me` no responde, abre con ella; solo un 401 la borra.

Verificado en el navegador apagando la API de verdad: abre con la sesión y la
sala guardadas, el pedido queda en cola, sale solo al volver y no se duplica al
recargar. La versión compilada, con la red cortada en Chrome, abre la carta
entera desde la caché.

## Carta desde foto (`features/menu/CartaDesdeFoto.tsx`)

**Ahora mismo está apagada** (`CARTA_FOTO_ACTIVA = false` en `lib/cartaFoto.ts`):
se ve en Menú con «Pronto», en la portada y en los planes como «(próximamente)»,
y la pantalla solo dice «Próximamente», sin dejar subir nada. La cuenta de la API
de Claude se quedó sin saldo; se probó en el QA y Anthropic respondió
`credit balance is too low`. Para encenderla: cargar crédito, comprobar que
`ANTHROPIC_API_KEY` sigue en el servidor y poner el interruptor en `true`.

`/menu/desde-foto`, enlazada desde Menú. Sin el plan (`tienePlan('menu_import')`)
explica que es de Pro y manda a Ajustes › Plan, en vez de esconderse. Con él:
subir la foto, esperar (puede pasar del minuto: la llamada lleva 180 s de
`timeout`) y revisar un borrador editable antes de «Guardar».

- **La foto se reduce en el móvil** a 2000 px antes de subirla; si el navegador
  no puede, va tal cual.
- **Varias páginas suman al mismo borrador**, juntando las secciones con el
  mismo nombre.
- **Lo que ya está en la carta sale sin marcar**, y un plato marcado sin precio
  no deja guardar.
- **El precio solo admite cifras.** El dinero va sin decimales en toda la app, y
  «9.500» leído como número eran nueve pesos y medio: se encontró probándolo.
- Desmarcado se nota por el fondo, no por opacidad: con `opacity-60` el texto
  bajaba de AA.

## La carta: sugerencias y lo de la última vez

«¿Algo más?» en el carrito ofrece hasta cuatro productos con `is_suggested` que no
estén ya en él. «Lo de la última vez» se guarda en el móvil (`ultimo:{slug}`), no
en una cuenta, y solo repite lo que sigue a la venta con sus adicionales.

## La cocina va aparte

`/cocina` se salta el armazón (`sinMarco` en `Layout`): es una pantalla colgada que
se mira a dos metros con las manos ocupadas, y cualquier barra le roba sitio.

Su altura sale de un flex real, no de restar una cabecera que se dé por fija —en
pantallas estrechas la cabecera envuelve y crece. Cada columna tiene su propio
scroll. En móvil se ve una columna a la vez con pestañas que llevan el conteo.

## Tiempo real

`useCanalCocina` se suscribe al canal privado de Reverb. **Sin `queue:work` en el
backend no llega ningún evento**, así que hay un `refetchInterval` de red de
seguridad: sin él la cocina se quedaría mirando una pantalla congelada sin saberlo.

`useCanalMesas` hace lo mismo para el plano de sala y suena con cada aviso nuevo de
un comensal (si `notify_sound` está activo). Recuerda cuáles ya anunció porque la
mesa emite también por otros cambios con el aviso todavía pendiente. El sonido es
el de la cocina y vive en `lib/avisoSonoro.ts`.

Cada tarjeta del plano muestra **lo más urgente**: quiere pagar, llama, pide
(propuesta sin confirmar), el estado del pedido y, al final, el de la mesa. Los
botones «Atendido» y «Reiniciar código» van fuera del enlace de la tarjeta, y el
segundo solo para admin y mesero: a la caja el backend le daría 403.

## Comandos

```bash
npm run dev
```

```bash
npm run build
```

```bash
npx tsc -b --noEmit
```

`tsc -b` usa la configuración del proyecto y detecta cosas que `tsc --noEmit` a
secas deja pasar — un import sin usar salió así.

## Verificación

No hay tests automatizados en el frontend. Lo que sí se hace, y conviene mantener,
es comprobar en el navegador midiendo: contraste resuelto con canvas (Tailwind 4
emite `oklch` y un parseo a mano de RGB da números falsos), tamaños táctiles y
desbordes a 375, 768 y 1440.

**El panel del navegador integrado no despacha eventos de scroll ni dispara
`IntersectionObserver`**: la página cuenta como oculta y no compone. `scrollTo`
mueve el offset pero no avisa a nadie, y el scroll suave no avanza. Lo que
depende del scroll se verifica simulando la regla sobre las posiciones reales de
los elementos —así salió lo de la última sección inalcanzable—, y la parte de
eventos hay que confirmarla a mano en un navegador de verdad.

## Pendiente

- **Sin tests.** Un Vitest + Testing Library sobre `lib/formato.ts` y el carrito
  de `NuevoPedido` cubriría lo que más duele si se rompe.
- **El bundle ronda los 560 KB** (166 gzip). Cuando moleste, partir por rutas con
  `React.lazy` — la cocina y el menú público no necesitan el panel entero.
- **Fotos de producto**: la interfaz ya las muestra y tiene un sustituto digno,
  pero los productos sembrados vienen sin imagen.
