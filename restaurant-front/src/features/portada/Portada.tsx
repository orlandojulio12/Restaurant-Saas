import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, MotionConfig } from 'motion/react'
import { Slide } from '@animate-ui/react/primitives/effects/slide'
import { SplittingText } from '@animate-ui/react/primitives/texts/splitting'
import { Check, ChefHat, ChevronDown, Package, QrCode, ReceiptText, Wallet } from 'lucide-react'
import { ArrowRight } from '../../components/iconos/arrow-right'
import { useTitulo } from '../../lib/useTitulo'
import DemoMesa from './DemoMesa'

/**
 * La puerta de entrada del producto: la única pantalla del panel que un
 * buscador puede leer.
 *
 * Todo lo que afirma existe en la aplicación, y los precios son los del
 * sembrado de planes (`PlanSeeder`). El bot de WhatsApp no se anuncia: nunca ha
 * hablado con Meta.
 */
const FOTOS = [
  ['/fotos/bandeja-paisa.webp', 'Bandeja paisa'],
  ['/fotos/empanadas.webp', 'Empanadas'],
  ['/fotos/arroz-con-pollo.webp', 'Arroz con pollo'],
  ['/fotos/sobrebarriga.webp', 'Carne a la brasa'],
  ['/fotos/tres-leches.webp', 'Torta tres leches'],
]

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

const PASOS = [
  ['Imprime tus QR', 'Creas la carta y las mesas, y la hoja de códigos sale lista para recortar.'],
  ['Tus clientes piden', 'Escanean, eligen y envían. Si quieres, el mesero confirma antes de que baje a cocina.'],
  ['Cocinas y cobras', 'La cocina lo ve al momento y la caja sabe cuánto debe cada quien.'],
]

const PLANES = [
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

const PREGUNTAS = [
  ['¿El cliente tiene que descargar una aplicación?', 'No. Escanea el código QR de la mesa y la carta se abre en el navegador de su móvil.'],
  ['¿Cómo se divide la cuenta?', 'Cada persona pide desde su propio teléfono. La carta muestra lo que pidió cada quien, o el total a partes iguales.'],
  ['¿Sirve para pedidos para llevar?', 'Sí. Una mesa puede pedir para llevar y sigue entrando en la misma cuenta.'],
  ['¿Puedo empezar sin pagar?', 'Sí. El plan Gratis permite 2 mesas, 20 productos y 20 pedidos al día.'],
]

const boton =
  'inline-flex min-h-13 items-center justify-center gap-2 rounded-full px-7 font-bold transition hover:-translate-y-0.5'

export default function Portada() {
  useTitulo('Carta digital con QR y pedidos en mesa')

  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-piedra-50">
        <div className="brasas text-white">
          <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4">
            <span className="flex items-center gap-2 font-bold">
              <img src="/favicon.svg" alt="" width={36} height={36} />
              <span className="max-sm:sr-only">Restaurante Dinámico</span>
            </span>
            <nav aria-label="Principal" className="flex items-center gap-1 text-sm font-semibold">
              <a href="#precios" className="flex min-h-11 items-center px-3 text-piedra-200 hover:text-white">
                Precios
              </a>
              <Link to="/entrar" className="flex min-h-11 items-center px-3 text-piedra-200 hover:text-white">
                Entrar
              </Link>
              <Link to="/registro" className="flex min-h-11 items-center rounded-full bg-white px-4 text-noche-900">
                Crear cuenta
              </Link>
            </nav>
          </header>

          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-8 lg:grid-cols-[1.15fr_1fr]">
            <div className="min-w-0">
              <p className="text-sm font-bold uppercase text-azafran" style={{ letterSpacing: '0.16em' }}>
                Carta digital con QR para restaurantes
              </p>
              <h1
                aria-label="Tus clientes piden desde la mesa."
                className="mt-4 text-5xl font-extrabold leading-[1.02] sm:text-6xl lg:text-7xl"
              >
                <SplittingText
                  aria-hidden
                  type="words"
                  text="Tus clientes piden desde la mesa."
                  stagger={0.07}
                />
              </h1>
              <Slide delay={450} offset={30}>
                <p className="mt-6 max-w-xl text-lg text-piedra-200">
                  La cocina lo ve al instante, la caja cobra sin sumar a mano y cada comensal sabe lo
                  que le toca pagar.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link to="/registro" className={`${boton} bg-azafran text-noche-900`}>
                    Crear mi carta gratis <ArrowRight size={20} animate loop loopDelay={1600} />
                  </Link>
                  <a href="#funciones" className={`${boton} border border-white/30`}>
                    Ver qué hace
                  </a>
                </div>
              </Slide>
            </div>

            <Slide delay={250} direction="up" offset={60} className="min-w-0">
              <DemoMesa />
            </Slide>
          </div>
        </div>

        <div className="overflow-hidden bg-noche-900 pb-10">
          <div className="desfile flex w-max gap-4">
            {[...FOTOS, ...FOTOS].map(([src, alt], i) => (
              <img
                key={i}
                src={src}
                alt={i < FOTOS.length ? alt : ''}
                width={240}
                height={240}
                loading="lazy"
                className="h-48 w-48 rounded-3xl object-cover sm:h-60 sm:w-60"
              />
            ))}
          </div>
        </div>

        <main className="mx-auto max-w-6xl px-5">
          <section id="funciones" className="py-20" aria-labelledby="t-funciones">
            <h2 id="t-funciones" className="max-w-xl text-4xl font-extrabold text-piedra-900">
              Del QR a la caja, sin papelitos
            </h2>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FUNCIONES.map(({ icono: Icono, ...f }, i) => (
                <motion.li
                  key={f.titulo}
                  initial={{ opacity: 0, y: 28 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -6 }}
                  viewport={{ once: true, margin: '-60px' }}
                  transition={{ delay: i * 0.05, type: 'spring', stiffness: 220, damping: 24 }}
                  className={`group alzado rounded-3xl border border-piedra-200 bg-white p-7 ${f.ancho}`}
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-marca-100 text-marca-700 transition group-hover:rotate-6 group-hover:bg-marca-600 group-hover:text-white">
                    <Icono size={24} aria-hidden />
                  </span>
                  <h3 className="mt-5 text-xl font-bold text-piedra-900">{f.titulo}</h3>
                  <p className="mt-2 text-piedra-600">{f.texto}</p>
                </motion.li>
              ))}
            </ul>
          </section>

          <section className="pb-20" aria-labelledby="t-pasos">
            <h2 id="t-pasos" className="text-4xl font-extrabold text-piedra-900">
              Cómo empiezas
            </h2>
            <ol className="mt-10 grid gap-8 md:grid-cols-3">
              {PASOS.map(([titulo, texto], i) => (
                <motion.li
                  key={titulo}
                  initial={{ opacity: 0, x: -24 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.12 }}
                  className="border-t-4 border-marca-600 pt-5"
                >
                  <span className="cifras text-5xl font-extrabold text-marca-600">{i + 1}</span>
                  <h3 className="mt-2 text-xl font-bold text-piedra-900">{titulo}</h3>
                  <p className="mt-2 text-piedra-600">{texto}</p>
                </motion.li>
              ))}
            </ol>
          </section>

          <section id="precios" className="pb-20" aria-labelledby="t-precios">
            <h2 id="t-precios" className="text-4xl font-extrabold text-piedra-900">
              Precios por mes
            </h2>
            <p className="mt-2 text-piedra-600">En pesos colombianos. Empiezas en el plan Gratis.</p>
            <ul className="mt-10 grid gap-4 md:grid-cols-3">
              {PLANES.map((p, i) => (
                <motion.li
                  key={p.nombre}
                  initial={{ opacity: 0, y: 28 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -8 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08, type: 'spring', stiffness: 220, damping: 24 }}
                  className={`flex flex-col rounded-3xl p-7 ${
                    p.destacado ? 'brasas text-white shadow-2xl' : 'border border-piedra-200 bg-white text-piedra-900'
                  }`}
                >
                  <h3 className="text-lg font-bold">{p.nombre}</h3>
                  <p className="cifras mt-2 text-4xl font-extrabold">{p.precio}</p>
                  <ul className="mt-6 flex-1 space-y-2">
                    {p.incluye.map((x) => (
                      <li key={x} className="flex items-center gap-2">
                        <Check size={18} aria-hidden className={p.destacado ? 'text-azafran' : 'text-marca-600'} />
                        {x}
                      </li>
                    ))}
                  </ul>
                  <Link
                    to="/registro"
                    className={`${boton} mt-8 ${p.destacado ? 'bg-azafran text-noche-900' : 'bg-piedra-900 text-white'}`}
                  >
                    Empezar
                  </Link>
                </motion.li>
              ))}
            </ul>
          </section>

          <Preguntas />
        </main>

        <footer className="brasas px-5 py-14 text-center text-white">
          <h2 className="text-3xl font-extrabold">Pon el QR en tu primera mesa</h2>
          <Link to="/registro" className={`${boton} mt-6 bg-azafran text-noche-900`}>
            Crear mi carta gratis
          </Link>
          <p className="mx-auto mt-10 max-w-2xl text-xs text-piedra-300">
            Fotos de ejemplo de Wikimedia Commons, CC BY 2.0: Edgar Zuniga Jr., Infrogmation of New
            Orleans, rat_racer, T.Tseng y @joefoodie.
          </p>
        </footer>
      </div>
    </MotionConfig>
  )
}

/** Las respuestas cerradas siguen en el documento: un buscador las lee igual. */
function Preguntas() {
  const [abierta, setAbierta] = useState<number | null>(0)

  return (
    <section className="pb-24" aria-labelledby="t-preguntas">
      <h2 id="t-preguntas" className="text-4xl font-extrabold text-piedra-900">
        Preguntas frecuentes
      </h2>
      <div className="mt-8 divide-y divide-piedra-200 rounded-3xl border border-piedra-200 bg-white">
        {PREGUNTAS.map(([pregunta, respuesta], i) => (
          <div key={pregunta}>
            <h3>
              <button
                onClick={() => setAbierta(abierta === i ? null : i)}
                aria-expanded={abierta === i}
                className="flex min-h-16 w-full items-center justify-between gap-4 px-6 text-left font-semibold text-piedra-900"
              >
                {pregunta}
                <ChevronDown
                  size={20}
                  aria-hidden
                  className={`shrink-0 transition-transform ${abierta === i ? 'rotate-180' : ''}`}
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
              <p className="px-6 pb-5 text-piedra-600">{respuesta}</p>
            </motion.div>
          </div>
        ))}
      </div>
    </section>
  )
}
