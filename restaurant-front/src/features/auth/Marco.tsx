import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion, MotionConfig } from 'motion/react'
import { SplittingText } from '@animate-ui/react/primitives/texts/splitting'
import { ImagotipoTalva } from '../../components/marca/Talva'

/** Lo que el dueño gana, en cifras antes que en adjetivos (tono Talva). */
const PRUEBAS = [
  ['0 apps', 'que instalar: el cliente pide desde el navegador'],
  ['1 cuenta', 'por mesa, dividida sola por comensal'],
  ['4 roles', 'cada uno ve solo lo suyo: admin, sala, caja y cocina'],
]

/**
 * La pantalla partida de entrar y registrarse: la marca Talva a un lado, el
 * formulario al otro. Es del producto, no de un restaurante: aquí todavía no
 * se sabe de qué local es quien entra.
 */
export default function Marco({
  titulo,
  bajada,
  children,
}: {
  titulo: string
  bajada: string
  children: ReactNode
}) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="grid min-h-dvh bg-marfil lg:grid-cols-[1fr_1.1fr]">
        <aside className="fondo-verde relative hidden flex-col justify-between overflow-hidden p-12 text-marfil lg:flex">
          {/* La cuadrícula del isotipo, casi invisible: orden, no decoración. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                'linear-gradient(rgb(255 255 255 / 0.05) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.05) 1px, transparent 1px)',
              backgroundSize: '48px 48px',
              maskImage: 'radial-gradient(40rem 30rem at 30% 35%, black, transparent 75%)',
            }}
          />

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 120, damping: 20 }}
            className="relative"
          >
            <Link to="/" aria-label="Talva, ir a la portada" className="inline-flex min-h-11 items-center">
              <ImagotipoTalva alto={64} />
            </Link>
            <p className="mt-5 font-display text-lg font-semibold text-piedra-200">
              Todo en su punto.
            </p>
            <p className="mt-1 text-sm text-piedra-200">Software para restaurantes y plazoletas de comida</p>
          </motion.div>

          <div className="relative max-w-md">
            <p
              aria-label="Tu operación, en control."
              className="font-display text-5xl font-extrabold leading-[1.05]"
              style={{ letterSpacing: '-0.03em' }}
            >
              <SplittingText aria-hidden type="words" text="Tu operación, en control." stagger={0.08} />
            </p>
            <ul className="mt-10 space-y-4">
              {PRUEBAS.map(([cifra, texto], i) => (
                <motion.li
                  key={cifra}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.5 + i * 0.1, type: 'spring', stiffness: 220, damping: 26 }}
                  className="flex items-baseline gap-3 border-t border-white/15 pt-4"
                >
                  <span className="cifras w-24 shrink-0 text-lg font-bold">{cifra}</span>
                  <span className="text-piedra-200">{texto}</span>
                </motion.li>
              ))}
            </ul>
          </div>
        </aside>

        <main className="flex items-center justify-center p-5">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 220, damping: 24 }}
            className="w-full max-w-sm"
          >
            <div className="mb-8">
              <Link to="/" aria-label="Talva, ir a la portada" className="inline-flex min-h-11 items-center text-verde lg:hidden">
                <ImagotipoTalva alto={30} />
              </Link>
              <h1 className="mt-4 text-3xl font-extrabold text-tinta lg:mt-0">{titulo}</h1>
              <p className="mt-1 text-tinta-suave">{bajada}</p>
            </div>
            {children}
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  )
}
