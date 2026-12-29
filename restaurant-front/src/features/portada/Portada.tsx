import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { motion, MotionConfig } from 'motion/react'
import { Slide } from '@animate-ui/react/primitives/effects/slide'
import { Magnetic } from '@animate-ui/react/primitives/effects/magnetic'
import { SplittingText } from '@animate-ui/react/primitives/texts/splitting'
import { HighlightText } from '@animate-ui/react/primitives/texts/highlight'
import { Check, ChefHat, ChevronDown, Package, QrCode, ReceiptText, Store, Wallet } from 'lucide-react'
import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
import { ArrowRight } from '../../components/iconos/arrow-right'
import { ImagotipoTalva } from '../../components/marca/Talva'
import { textoSobre } from '../../lib/paleta'
import { useTitulo } from '../../lib/useTitulo'
import DemoMesa from './DemoMesa'
import { publico } from '../publico/clientePublico'
import type { PlanPublico } from '../../api/tipos'
import { NOMBRE_CARTA_FOTO } from '../../lib/cartaFoto'
import { dinero } from '../../lib/formato'

/**
 * La puerta de entrada del producto: la única pantalla del panel que un
 * buscador puede leer, y la que más lleva la marca Talva.
 *
 * Todo lo que afirma existe en la aplicación, y los precios son los del
 * sembrado de planes (`PlanSeeder`). El bot de WhatsApp no se anuncia: nunca ha
 * hablado con Meta.
 *
 * Reglas de la marca que se notan aquí: un solo relleno verde por pantalla (el
 * botón principal), la champaña como detalle y nunca como texto corrido, y el
 * serif editorial solo en dos o tres palabras.
 */
const FUNCIONES = [
  {
    icono: QrCode,
    titulo: 'Carta con tu marca',
    texto: 'Tu color, tu logo y tu portada. El cliente abre el menú desde el QR de su mesa, sin instalar nada.',
    ancho: 'lg:col-span-2',
  },
  {
    icono: ReceiptText,
    titulo: 'Cuenta dividida sola',
    texto: 'Cada comensal pide desde su móvil, así que cada quien ve exactamente lo que le toca.',
    ancho: '',
  },
  {
    icono: ChefHat,
    titulo: 'Cocina en tiempo real',
    texto: 'Las comandas llegan a la pantalla de cocina y cambian de estado a la vista de todos.',
    ancho: '',
  },
  {
    icono: Wallet,
    titulo: 'Caja sin calculadora',
    texto: 'Cobra la mesa entera o solo a quien se va, con el vuelto ya calculado.',
    ancho: '',
  },
  {
    icono: Package,
    titulo: 'Inventario y números',
    texto: 'En el plan Pro: ingredientes que se descuentan solos, reportes y punto de equilibrio.',
    ancho: '',
  },
]

/** Tres cartas de ejemplo: el mismo producto, tres restaurantes distintos. */
const LOCALES = [
  { nombre: 'La Fonda de Rosa', hex: '#C4361A', platos: [['Bandeja paisa', '25.000'], ['Mazamorra', '6.000']] },
  { nombre: 'Guadua Cocina', hex: '#264C3B', platos: [['Ajiaco', '22.000'], ['Limonada de coco', '9.000']] },
  { nombre: 'Maíz & Brasa', hex: '#F2C230', platos: [['Arepa de chócolo', '12.000'], ['Chuzo mixto', '18.000']] },
]

const PASOS = [
  ['Imprime tus QR', 'Creas la carta y las mesas, y la hoja de códigos sale lista para recortar.'],
  ['Tus clientes piden', 'Escanean, eligen y envían. Si quieres, el mesero confirma antes de que baje a cocina.'],
  ['Cocinas y cobras', 'La cocina lo ve al momento y la caja sabe cuánto debe cada quien.'],
]

type Tarjeta = { nombre: string; precio: string; incluye: string[]; destacado: boolean }

/**
 * Lo que se ve mientras llegan los precios de verdad, o si la API no responde.
 * Los precios mandan desde el panel de la plataforma (`GET /plans`); esta copia
 * sale del PlanSeeder y solo evita una sección vacía.
 */
const PLANES: Tarjeta[] = [
  { nombre: 'Gratis', precio: '$ 0', incluye: ['2 mesas', '20 productos', '20 pedidos al día'], destacado: false },
  {
    nombre: 'Básico',
    precio: '$ 49.000',
    incluye: ['10 mesas', '100 productos', 'Pedidos ilimitados', 'Reportes'],
    destacado: true,
  },
  {
    nombre: 'Pro',
    precio: '$ 99.000',
    incluye: ['Mesas y productos ilimitados', 'Inventario', 'Finanzas', 'Reportes'],
    destacado: false,
  },
]

/** Un plan tal como lo describe la portada: sin el bot de WhatsApp, que aún no habla con Meta. */
function aTarjeta(p: PlanPublico, destacado: boolean): Tarjeta {
  const cupo = (n: number, texto: string) => (n > 0 ? `${n} ${texto}` : null)
  const ilimitados = [p.max_tables <= 0 && 'Mesas', p.max_products <= 0 && 'productos'].filter(Boolean)

  return {
    nombre: p.display_name,
    precio: dinero(p.price_monthly),
    destacado,
    incluye: [
      ilimitados.length === 2 ? 'Mesas y productos ilimitados' : null,
      cupo(p.max_tables, 'mesas'),
      cupo(p.max_products, 'productos'),
      p.max_daily_orders > 0 ? `${p.max_daily_orders} pedidos al día` : 'Pedidos ilimitados',
      p.has_inventory ? 'Inventario' : null,
      p.has_financials ? 'Finanzas' : null,
      p.has_reports ? 'Reportes' : null,
      p.has_menu_import ? NOMBRE_CARTA_FOTO : null,
    ].filter((x): x is string => Boolean(x)),
  }
}

function usePlanes(para: 'restaurant' | 'food_court') {
  return useQuery({
    queryKey: ['planes-publicos', para],
    queryFn: async () => (await publico.get<PlanPublico[]>('/plans', { params: para === 'food_court' ? { para } : {} })).data,
    staleTime: 10 * 60_000,
    retry: 1,
  })
}

const PREGUNTAS = [
  ['¿El cliente tiene que descargar una aplicación?', 'No. Escanea el código QR de la mesa y la carta se abre en el navegador de su móvil.'],
  ['¿Mi carta sale con la marca de Talva?', 'No. Lleva tu logo, tu color y tu portada. Talva solo firma con una línea pequeña al pie.'],
  ['¿Cómo se divide la cuenta?', 'Cada persona pide desde su propio teléfono. La carta muestra lo que pidió cada quien, o el total a partes iguales.'],
  ['¿Sirve para pedidos para llevar?', 'Sí. Una mesa puede pedir para llevar y sigue entrando en la misma cuenta.'],
]

const PREGUNTA_GRATIS = '¿Puedo empezar sin pagar?'

const boton =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] px-6 font-display font-bold transition-colors'

/** Rótulo pequeño de sección, con el único punto champaña de cada bloque. */
function Rotulo({ children, claro = false }: { children: string; claro?: boolean }) {
  return (
    <p
      className={`flex items-center gap-2 text-xs font-semibold uppercase ${claro ? 'text-piedra-200' : 'text-mineral'}`}
      style={{ letterSpacing: '0.16em' }}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-champana" />
      {children}
    </p>
  )
}

export default function Portada() {
  useTitulo('Carta digital con QR y pedidos en mesa')

  const restaurantes = usePlanes('restaurant')
  const lotes = usePlanes('food_court')

  // El del medio va en verde: es una pista visual, no un «el más elegido» que no se ha medido.
  const recibidos = restaurantes.data ?? []
  const planes = recibidos.length
    ? recibidos.map((p, i) => aTarjeta(p, recibidos.length >= 3 && i === 1))
    : PLANES
  const gratis = recibidos.find((p) => p.price_monthly === 0)
  const respuestaGratis = gratis
    ? `Sí. El plan ${gratis.display_name} permite ${[
        gratis.max_tables > 0 ? `${gratis.max_tables} mesas` : 'mesas sin límite',
        gratis.max_products > 0 ? `${gratis.max_products} productos` : 'productos sin límite',
        gratis.max_daily_orders > 0 ? `${gratis.max_daily_orders} pedidos al día` : 'pedidos sin límite',
      ].join(', ').replace(/, ([^,]*)$/, ' y $1')}. Además, todo restaurante nuevo empieza con 14 días de Pro gratis.`
    : 'Sí. El plan Gratis permite 2 mesas, 20 productos y 20 pedidos al día. Además, todo restaurante nuevo empieza con 14 días de Pro gratis.'
  const loteDePago = (lotes.data ?? []).filter((p) => p.price_monthly > 0).sort((a, b) => a.price_monthly - b.price_monthly)[0]

  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-marfil text-tinta">
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[10px] focus:bg-white focus:px-4 focus:py-3"
        >
          Saltar al contenido
        </a>

        <header className="sticky top-0 z-30 border-b border-linea/70 bg-marfil/85 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3">
            <Link to="/" aria-label="Talva, inicio" className="flex min-h-11 items-center text-verde">
              <ImagotipoTalva alto={28} />
            </Link>
            <nav aria-label="Principal" className="flex items-center gap-1 text-sm font-semibold">
              <a href="#funciones" className="hidden min-h-11 items-center px-3 text-tinta-suave hover:text-verde md:flex">
                Funciones
              </a>
              <a href="#tu-marca" className="hidden min-h-11 items-center px-3 text-tinta-suave hover:text-verde md:flex">
                Tu marca
              </a>
              <a href="#precios" className="hidden min-h-11 items-center px-3 text-tinta-suave hover:text-verde sm:flex">
                Precios
              </a>
              <Link to="/entrar" className="flex min-h-11 items-center px-3 text-tinta-suave hover:text-verde">
                Entrar
              </Link>
              <Link
                to="/registro"
                className="ml-1 flex min-h-11 items-center whitespace-nowrap rounded-[10px] border border-verde px-4 text-verde transition-colors hover:bg-verde hover:text-marfil"
              >
                Crear cuenta
              </Link>
            </nav>
          </div>
        </header>

        {/* ── Portada ─────────────────────────────────────────────────── */}
        <section className="relative overflow-hidden">
          {/* La cuadrícula del isotipo, de fondo y casi invisible: las mesas en orden. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-[0.5]"
            style={{
              backgroundImage:
                'linear-gradient(var(--color-arena) 1px, transparent 1px), linear-gradient(90deg, var(--color-arena) 1px, transparent 1px)',
              backgroundSize: '48px 48px',
              maskImage: 'radial-gradient(60rem 30rem at 70% 20%, black, transparent 75%)',
            }}
          />

          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-14 lg:grid-cols-[1.15fr_1fr] lg:pt-20">
            <div className="min-w-0">
              <Rotulo>Carta digital con QR para restaurantes</Rotulo>
              <h1
                aria-label="Tu restaurante, en control."
                className="mt-5 text-5xl font-extrabold leading-[1.02] text-verde sm:text-6xl lg:text-7xl"
                style={{ letterSpacing: '-0.035em' }}
              >
                <span aria-hidden>
                  <SplittingText type="words" text="Tu restaurante," stagger={0.08} />{' '}
                  <motion.span
                    className="inline-block font-editorial font-normal italic text-mineral"
                    style={{ letterSpacing: '-0.01em' }}
                    initial={{ opacity: 0, y: 24, filter: 'blur(8px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ delay: 0.35, type: 'spring', stiffness: 120, damping: 18 }}
                  >
                    en control.
                  </motion.span>
                </span>
              </h1>
              <Slide delay={450} offset={30}>
                <p className="mt-6 max-w-xl text-lg leading-relaxed text-tinta-suave">
                  Tus clientes piden desde la mesa. La cocina lo ve al instante, la caja cobra sin
                  sumar a mano y cada comensal sabe lo que le toca pagar.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <Magnetic strength={0.25} range={90} disableOnTouch>
                    <Link to="/registro" className={`${boton} bg-verde text-marfil hover:bg-marca-700`}>
                      Crear mi carta gratis <ArrowRight size={20} animate loop loopDelay={1600} />
                    </Link>
                  </Magnetic>
                  <a href="#tu-marca" className={`${boton} text-verde hover:bg-arena`}>
                    Ver cómo se ve tu carta
                  </a>
                </div>
                <p className="mt-6 text-sm text-tinta-suave">
                  14 días de Pro gratis · El cliente no instala nada
                </p>
              </Slide>
            </div>

            <Slide delay={250} direction="up" offset={60} className="min-w-0">
              <DemoMesa />
            </Slide>
          </div>
        </section>

        <main id="contenido" className="mx-auto max-w-6xl px-5">
          {/* ── Funciones ─────────────────────────────────────────────── */}
          <section id="funciones" className="scroll-mt-20 py-24" aria-labelledby="t-funciones">
            <Rotulo>Funciones</Rotulo>
            <h2 id="t-funciones" className="mt-4 max-w-2xl text-4xl font-extrabold text-verde sm:text-5xl" style={{ letterSpacing: '-0.03em' }}>
              Del QR a la caja,{' '}
              <HighlightText
                text="sin papelitos"
                inView
                className="rounded-md bg-gradient-to-r from-champana/40 to-champana/40 bg-no-repeat px-1"
                transition={{ duration: 1.2, ease: 'easeInOut' }}
              />
              .
            </h2>
            <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FUNCIONES.map(({ icono: Icono, ...f }, i) => (
                <motion.li
                  key={f.titulo}
                  initial={{ opacity: 0, y: 28 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -6 }}
                  viewport={{ once: true, margin: '-60px' }}
                  transition={{ delay: i * 0.05, type: 'spring', stiffness: 220, damping: 24 }}
                  className={`group rounded-[14px] border border-linea bg-blanco-calido p-7 transition-shadow hover:shadow-[0_18px_40px_-18px_rgb(31_58_50/0.35)] ${f.ancho}`}
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-[10px] bg-marca-100 text-verde transition group-hover:-rotate-6 group-hover:bg-verde group-hover:text-marfil">
                    <Icono size={24} aria-hidden />
                  </span>
                  <h3 className="mt-5 text-xl font-bold text-tinta">{f.titulo}</h3>
                  <p className="mt-2 leading-relaxed text-tinta-suave">{f.texto}</p>
                </motion.li>
              ))}
            </ul>
          </section>
        </main>

        {/* ── Multimarca ─────────────────────────────────────────────────── */}
        <section id="tu-marca" className="fondo-verde scroll-mt-16 text-marfil" aria-labelledby="t-marca">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-24 lg:grid-cols-[1fr_1.3fr]">
            <div>
              <Rotulo claro>Tu marca, no la nuestra</Rotulo>
              <h2 id="t-marca" className="mt-4 text-4xl font-extrabold sm:text-5xl" style={{ letterSpacing: '-0.03em' }}>
                Tu cliente ve tu restaurante.{' '}
                <span className="font-editorial font-normal italic text-salvia">Nosotros, solo al pie.</span>
              </h2>
              <p className="mt-6 max-w-md text-lg leading-relaxed text-piedra-200">
                Cada local sube su logo y su portada y elige su color. La carta se pinta entera con
                ese color, y el texto encima se elige midiendo contraste para que se lea al sol.
              </p>
              <ul className="mt-8 space-y-3 text-piedra-200">
                {['Tu logo y tu portada arriba', 'Tu color en botones, precios y cuenta', 'Talva firma con una línea pequeña y gris'].map(
                  (x) => (
                    <li key={x} className="flex items-center gap-3">
                      <Check size={18} aria-hidden className="shrink-0 text-salvia" />
                      {x}
                    </li>
                  ),
                )}
              </ul>
            </div>

            <ul className="grid gap-4 sm:grid-cols-3" aria-label="Tres cartas de ejemplo">
              {LOCALES.map((l, i) => (
                <motion.li
                  key={l.nombre}
                  initial={{ opacity: 0, y: 40, rotate: i === 1 ? 0 : i === 0 ? -3 : 3 }}
                  whileInView={{ opacity: 1, y: i === 1 ? -16 : 0, rotate: i === 1 ? 0 : i === 0 ? -2 : 2 }}
                  whileHover={{ y: i === 1 ? -26 : -10, rotate: 0 }}
                  viewport={{ once: true, margin: '-80px' }}
                  transition={{ delay: i * 0.12, type: 'spring', stiffness: 160, damping: 20 }}
                  className="carta-del-local overflow-hidden rounded-[18px] bg-piedra-50 text-piedra-900 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.5)]"
                >
                  <div className="px-4 pb-4 pt-5" style={{ background: l.hex, color: textoSobre(l.hex) }}>
                    <span
                      aria-hidden
                      className="flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-bold"
                      style={{ borderColor: textoSobre(l.hex) }}
                    >
                      {l.nombre
                        .split(/\s+/)
                        .filter((p) => /^[A-ZÁÉÍÓÚ]/.test(p))
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join('')}
                    </span>
                    <p className="mt-3 font-display text-base font-extrabold leading-tight">{l.nombre}</p>
                  </div>
                  <div className="space-y-2.5 p-4">
                    {l.platos.map(([plato, precio]) => (
                      <div key={plato} className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-medium">{plato}</span>
                        <span className="cifras shrink-0 text-piedra-600">$ {precio}</span>
                      </div>
                    ))}
                    <div
                      aria-hidden
                      className="mt-3 flex h-9 items-center justify-center rounded-lg text-xs font-bold"
                      style={{ background: l.hex, color: textoSobre(l.hex) }}
                    >
                      Pedir
                    </div>
                    <p className="pt-1 text-center text-[10px] text-piedra-500">Con tecnología de Talva</p>
                  </div>
                </motion.li>
              ))}
            </ul>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-5">
          {/* ── Pasos ───────────────────────────────────────────────────── */}
          <section className="py-24" aria-labelledby="t-pasos">
            <Rotulo>Cómo empiezas</Rotulo>
            <h2 id="t-pasos" className="mt-4 text-4xl font-extrabold text-verde sm:text-5xl" style={{ letterSpacing: '-0.03em' }}>
              Tres pasos y abres.
            </h2>
            <ol className="mt-12 grid gap-8 md:grid-cols-3">
              {PASOS.map(([titulo, texto], i) => (
                <motion.li
                  key={titulo}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.12, type: 'spring', stiffness: 200, damping: 24 }}
                  className="relative border-t border-linea pt-6"
                >
                  <motion.span
                    aria-hidden
                    className="absolute -top-px left-0 h-0.5 bg-verde"
                    initial={{ width: 0 }}
                    whileInView={{ width: '100%' }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.2 + i * 0.25, duration: 0.6, ease: 'easeOut' }}
                  />
                  <span className="cifras text-5xl font-extrabold text-verde">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="mt-3 text-xl font-bold text-tinta">{titulo}</h3>
                  <p className="mt-2 leading-relaxed text-tinta-suave">{texto}</p>
                </motion.li>
              ))}
            </ol>
          </section>

          {/* ── Plazoletas ──────────────────────────────────────────────── */}
          <section
            className="mb-24 flex flex-col gap-6 rounded-[14px] border border-linea bg-blanco-calido p-8 md:flex-row md:items-center md:justify-between"
            aria-labelledby="t-plazoleta"
          >
            <div className="flex items-start gap-5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-arena text-verde">
                <Store size={24} aria-hidden />
              </span>
              <div>
                <h2 id="t-plazoleta" className="text-2xl font-bold text-tinta">
                  ¿Administras una plazoleta de comidas?
                </h2>
                <p className="mt-2 max-w-xl leading-relaxed text-tinta-suave">
                  Crea la cuenta del lote, imprime los QR de las mesas compartidas y dale a cada local
                  un código para unirse. Cada uno sigue con su carta, su marca y sus ventas.
                </p>
                {lotes.data && lotes.data.length > 0 && (
                  <p className="mt-3 text-sm text-tinta">
                    El lote tiene su propio plan, aparte del de cada local: empieza gratis
                    {loteDePago && (
                      <>
                        {' '}y crece desde <strong className="cifras">{dinero(loteDePago.price_monthly)}</strong> al mes
                      </>
                    )}
                    .
                  </p>
                )}
              </div>
            </div>
            <Link to="/plazoleta/registro" className={`${boton} shrink-0 border border-verde text-verde hover:bg-verde hover:text-marfil`}>
              Registrar mi plazoleta
            </Link>
          </section>

          {/* ── Precios ─────────────────────────────────────────────────── */}
          <section id="precios" className="scroll-mt-20 pb-24" aria-labelledby="t-precios">
            <Rotulo>Precios</Rotulo>
            <h2 id="t-precios" className="mt-4 text-4xl font-extrabold text-verde sm:text-5xl" style={{ letterSpacing: '-0.03em' }}>
              Precios por mes
            </h2>
            <p className="mt-3 text-tinta-suave">En pesos colombianos. Empiezas en el plan Gratis.</p>
            <ul className="mt-12 grid gap-4 md:grid-cols-3">
              {planes.map((p, i) => (
                <motion.li
                  key={p.nombre}
                  initial={{ opacity: 0, y: 28 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -8 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08, type: 'spring', stiffness: 220, damping: 24 }}
                  className={`relative flex flex-col rounded-[14px] p-7 ${
                    p.destacado
                      ? 'fondo-verde text-marfil shadow-[0_30px_60px_-24px_rgb(31_58_50/0.6)]'
                      : 'border border-linea bg-blanco-calido text-tinta'
                  }`}
                >
                  <h3 className="text-lg font-bold">{p.nombre}</h3>
                  <p className="cifras mt-2 text-4xl font-extrabold">{p.precio}</p>
                  <ul className="mt-6 flex-1 space-y-2.5">
                    {p.incluye.map((x) => (
                      <li key={x} className="flex items-center gap-2">
                        <Check size={18} aria-hidden className={p.destacado ? 'text-salvia' : 'text-verde'} />
                        {x}
                      </li>
                    ))}
                  </ul>
                  <Link
                    to="/registro"
                    className={`${boton} mt-8 ${
                      p.destacado ? 'bg-marfil text-verde hover:bg-white' : 'border border-verde text-verde hover:bg-verde hover:text-marfil'
                    }`}
                  >
                    Empezar
                  </Link>
                </motion.li>
              ))}
            </ul>
          </section>

          <Preguntas extra={[PREGUNTA_GRATIS, respuestaGratis]} />
        </div>

        {/* ── Cierre ───────────────────────────────────────────────────── */}
        <footer className="fondo-verde text-marfil">
          <div className="mx-auto max-w-6xl px-5 py-20 text-center">
            <p className="font-editorial text-6xl italic sm:text-7xl">Sin tal vez.</p>
            <h2 className="mx-auto mt-4 max-w-xl text-2xl font-bold sm:text-3xl">Pon el QR en tu primera mesa hoy.</h2>
            <Magnetic strength={0.25} range={90} disableOnTouch className="mt-8 inline-block">
              <Link to="/registro" className={`${boton} bg-marfil text-verde hover:bg-white`}>
                Crear mi carta gratis <ArrowRight size={20} />
              </Link>
            </Magnetic>
          </div>
          <div className="border-t border-white/10">
            <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
              <div>
                <ImagotipoTalva alto={30} />
                <p className="mt-4 font-display font-semibold">Todo en su punto.</p>
                <p className="mt-3 max-w-xs text-sm leading-relaxed text-piedra-200">
                  Software para restaurantes y plazoletas de comida: carta digital con QR, pedidos en
                  mesa, cocina en tiempo real, caja, inventario y reportes.
                </p>
              </div>

              <nav aria-label="Producto">
                <p className="font-display text-sm font-bold">Producto</p>
                <ul className="mt-3 text-sm text-piedra-200">
                  {[
                    ['#funciones', 'Funciones'],
                    ['#tu-marca', 'Tu marca en la carta'],
                    ['#precios', 'Precios'],
                  ].map(([a, t]) => (
                    <li key={a}>
                      <a href={a} className="flex min-h-11 items-center hover:text-marfil">{t}</a>
                    </li>
                  ))}
                </ul>
              </nav>

              <div>
                <p className="font-display text-sm font-bold">Para todo tu equipo</p>
                <ul className="mt-3 space-y-3 text-sm text-piedra-200">
                  <li>Administración y reportes</li>
                  <li>Sala y mesas con QR</li>
                  <li>Pantalla de cocina</li>
                  <li>Caja y cuentas divididas</li>
                </ul>
              </div>

              <nav aria-label="Cuenta">
                <p className="font-display text-sm font-bold">Cuenta</p>
                <ul className="mt-3 text-sm text-piedra-200">
                  {[
                    ['/entrar', 'Entrar'],
                    ['/registro', 'Registrar mi restaurante'],
                    ['/plazoleta/entrar', 'Entrar a mi plazoleta'],
                    ['/plazoleta/registro', 'Registrar mi plazoleta'],
                  ].map(([a, t]) => (
                    <li key={a}>
                      <Link to={a} className="flex min-h-11 items-center hover:text-marfil">{t}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>

            <div className="border-t border-white/10">
              <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-piedra-200 sm:flex-row">
                <p>© {new Date().getFullYear()} Talva. Todos los derechos reservados.</p>
                <p>
                  Powered by <span className="font-semibold text-marfil">Orlando Julio</span>
                </p>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  )
}

/** Las respuestas cerradas siguen en el documento: un buscador las lee igual. */
function Preguntas({ extra }: { extra: [string, string] }) {
  const preguntas = [...PREGUNTAS, extra]
  const [abierta, setAbierta] = useState<number | null>(0)

  return (
    <section className="pb-24" aria-labelledby="t-preguntas">
      <Rotulo>Preguntas</Rotulo>
      <h2 id="t-preguntas" className="mt-4 text-4xl font-extrabold text-verde sm:text-5xl" style={{ letterSpacing: '-0.03em' }}>
        Preguntas frecuentes
      </h2>
      <div className="mt-10 divide-y divide-linea rounded-[14px] border border-linea bg-blanco-calido">
        {preguntas.map(([pregunta, respuesta], i) => (
          <div key={pregunta}>
            <h3>
              <button
                onClick={() => setAbierta(abierta === i ? null : i)}
                aria-expanded={abierta === i}
                className="flex min-h-16 w-full items-center justify-between gap-4 px-6 text-left font-semibold text-tinta"
              >
                {pregunta}
                <ChevronDown
                  size={20}
                  aria-hidden
                  className={`shrink-0 text-verde transition-transform ${abierta === i ? 'rotate-180' : ''}`}
                />
              </button>
            </h3>
            <motion.div
              initial={false}
              animate={{ height: abierta === i ? 'auto' : 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 32 }}
              className="overflow-hidden"
              inert={abierta !== i}
            >
              <p className="px-6 pb-5 leading-relaxed text-tinta-suave">{respuesta}</p>
            </motion.div>
          </div>
        ))}
      </div>
    </section>
  )
}
