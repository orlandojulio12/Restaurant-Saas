import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { SlidingNumber } from '@animate-ui/react/primitives/texts/sliding-number'
import { Check, Minus, Plus, UtensilsCrossed } from 'lucide-react'
import { variablesDeMarca } from '../../lib/paleta'

/**
 * La carta de la portada, que se puede tocar.
 *
 * Quien llega aquí no ha visto nunca el producto: añadir un plato, ver sumar la
 * cuenta y cambiar el color explica más que tres párrafos. No habla con el
 * servidor; los platos y precios son los del restaurante de demostración.
 */
const PLATOS = [
  { id: 1, nombre: 'Bandeja Paisa', precio: 25000 },
  { id: 2, nombre: 'Empanadas x3', precio: 7000 },
  { id: 3, nombre: 'Tres Leches', precio: 8000 },
]

const MARCAS = [
  { nombre: 'Tomate', hex: '#C4361A' },
  { nombre: 'Guadua', hex: '#264C3B' },
  { nombre: 'Vino', hex: '#6B2D3C' },
  { nombre: 'Maíz', hex: '#F2C230' },
]

export default function DemoMesa() {
  const [cantidades, setCantidades] = useState<Record<number, number>>({})
  const [marca, setMarca] = useState(MARCAS[0].hex)
  const [enviado, setEnviado] = useState(false)

  const total = PLATOS.reduce((s, p) => s + p.precio * (cantidades[p.id] ?? 0), 0)

  function cambiar(id: number, paso: number) {
    setEnviado(false)
    setCantidades((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + paso) }))
  }

  return (
    <div className="mx-auto w-full max-w-sm">
      <div
        style={variablesDeMarca(marca)}
        // La demo es una carta de verdad en miniatura: lleva la marca del
        // local, no la de Talva, igual que la que verá el comensal.
        className="carta-del-local overflow-hidden rounded-[2rem] border-8 border-verde bg-piedra-50 text-piedra-900 shadow-[0_30px_80px_-20px_rgb(31_58_50/0.45)]"
      >
        <div
          className="px-5 pb-4 pt-5 transition-colors duration-300"
          style={{ background: 'var(--marca-pura)', color: 'var(--tinta-marca)' }}
        >
          <p className="text-lg font-extrabold" style={{ fontFamily: 'var(--font-display)' }}>
            El Rincón de Prueba
          </p>
          <p className="text-sm font-semibold">Mesa 1 · tu pedido</p>
        </div>

        <ul className="px-4">
          {PLATOS.map((p) => {
            const n = cantidades[p.id] ?? 0

            return (
              <li key={p.id} className="flex items-center gap-3 border-b border-piedra-200 py-3">
                {/* Sin fotos de platos: son de cada restaurante y la portada no
                    tiene permiso para usarlas. Un hueco con el tono de la marca. */}
                <span
                  aria-hidden
                  className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-marca-100 text-marca-700 transition-colors duration-300"
                >
                  <UtensilsCrossed size={24} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.nombre}</p>
                  <p className="cifras text-sm text-piedra-600">$ {p.precio.toLocaleString('es-CO')}</p>
                </div>

                {n > 0 && (
                  <>
                    <motion.button
                      whileTap={{ scale: 0.85 }}
                      onClick={() => cambiar(p.id, -1)}
                      aria-label={`Quitar ${p.nombre}`}
                      className="flex h-11 w-9 items-center justify-center text-piedra-600"
                    >
                      <Minus size={18} />
                    </motion.button>
                    <span className="cifras w-4 text-center font-bold">{n}</span>
                  </>
                )}
                <motion.button
                  whileTap={{ scale: 0.8, rotate: 90 }}
                  onClick={() => cambiar(p.id, 1)}
                  aria-label={`Añadir ${p.nombre}`}
                  className="flex h-11 w-11 items-center justify-center rounded-full transition-colors duration-300"
                  style={{ background: 'var(--marca-pura)', color: 'var(--tinta-marca)' }}
                >
                  <Plus size={20} />
                </motion.button>
              </li>
            )
          })}
        </ul>

        <div className="p-4">
          <AnimatePresence mode="wait" initial={false}>
            {enviado ? (
              <motion.p
                key="ok"
                role="status"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex min-h-14 items-center gap-2 rounded-2xl bg-listo-suave px-4 text-sm font-semibold text-listo"
              >
                <Check size={20} /> La cocina ya tiene tu comanda
              </motion.p>
            ) : (
              <motion.button
                key="enviar"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                whileTap={{ scale: 0.97 }}
                disabled={total === 0}
                onClick={() => setEnviado(true)}
                className="flex min-h-14 w-full items-center justify-between rounded-2xl bg-piedra-900 px-5 font-bold text-white disabled:opacity-60"
              >
                <span>{total === 0 ? 'Toca + para pedir' : 'Enviar pedido'}</span>
                <span className="cifras flex items-center">
                  $&nbsp;
                  <SlidingNumber number={total} thousandSeparator="." />
                </span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
        <p className="pb-3 text-center text-[11px] text-piedra-500">Con tecnología de Talva</p>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-1">
        <span className="mr-2 text-sm text-tinta-suave">Prueba tu color:</span>
        {MARCAS.map((m) => (
          <button
            key={m.hex}
            onClick={() => setMarca(m.hex)}
            aria-label={`Color ${m.nombre}`}
            aria-pressed={marca === m.hex}
            className="flex h-11 w-11 items-center justify-center"
          >
            <span
              className={`h-6 w-6 rounded-full border-2 transition ${
                marca === m.hex ? 'scale-125 border-verde ring-2 ring-marfil' : 'border-linea'
              }`}
              style={{ background: m.hex }}
            />
          </button>
        ))}
      </div>
    </div>
  )
}
