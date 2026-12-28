import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion, MotionConfig } from 'motion/react'

/** La pantalla partida de entrar y registrarse: foto a un lado, formulario al otro. */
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
      <div className="grid min-h-dvh bg-piedra-50 lg:grid-cols-2">
        <aside className="relative hidden overflow-hidden lg:block">
          <motion.img
            src="/fotos/bandeja-paisa.webp"
            alt=""
            initial={{ scale: 1.18 }}
            animate={{ scale: 1.04 }}
            transition={{ duration: 6, ease: 'easeOut' }}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-noche-900 via-noche-900/40 to-transparent" />
          <p
            className="absolute bottom-10 left-10 max-w-md text-4xl font-extrabold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            La mesa pide, la cocina prepara y la cuenta se divide sola.
          </p>
        </aside>

        <main className="flex items-center justify-center p-5">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 220, damping: 24 }}
            className="w-full max-w-sm"
          >
            <div className="mb-8">
              <Link to="/" aria-label="Ir a la portada" className="inline-block">
                <img src="/favicon.svg" alt="" width={52} height={52} />
              </Link>
              <h1 className="mt-4 text-3xl font-extrabold text-piedra-900">{titulo}</h1>
              <p className="mt-1 text-piedra-600">{bajada}</p>
            </div>
            {children}
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  )
}
