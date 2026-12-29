import { useQuery } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { MotionConfig, motion } from 'motion/react'
import { useTitulo } from '../../lib/useTitulo'
import { variablesDeCarta } from '../../lib/paleta'
import { CodigoCompartir } from './AvisosMesa'
import { publico } from './clientePublico'
import MenuPublico from './MenuPublico'

type LocalPub = { name: string; slug: string; logo_url: string | null; brand_color: string | null }

type LotePub = {
  food_court: {
    name: string
    slug: string
    logo_url: string | null
    cover_url: string | null
    brand_color: string | null
    address: string | null
    currency: string
  }
  table: { id: number; number: string } | null
  table_code_required: boolean
  locals: LocalPub[]
}

/**
 * La carta del lote: lo que abre el QR de una mesa compartida de plazoleta.
 *
 * Primero los locales; al tocar uno se ve su carta, con su marca, y se puede
 * volver y seguir añadiendo de otro al mismo pedido. El local elegido va en la
 * URL (`?local=`) para que el botón atrás del móvil vuelva a la lista en vez de
 * sacar al comensal de la carta.
 */
export default function CartaLote() {
  const { slug = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const codigoMesa = params.get('mesa') ?? ''
  const local = params.get('local')

  const { data, isLoading, isError } = useQuery({
    queryKey: ['lote-publico', slug, codigoMesa],
    queryFn: async () =>
      (await publico.get<LotePub>(`/lote/${slug}`, { params: codigoMesa ? { qr: codigoMesa } : {} }))
        .data,
    retry: 1,
  })

  useTitulo(data && !local ? data.food_court.name : undefined, true)

  function ir(nuevo: { local?: string; ver?: string }) {
    const siguiente = new URLSearchParams()
    if (codigoMesa) siguiente.set('mesa', codigoMesa)
    if (nuevo.local) siguiente.set('local', nuevo.local)
    if (nuevo.ver) siguiente.set('ver', nuevo.ver)
    setParams(siguiente)
    window.scrollTo(0, 0)
  }

  if (isLoading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-piedra-50 text-piedra-600" role="status">
        Cargando…
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="grid min-h-dvh place-items-center bg-piedra-50 px-6 text-center">
        <div className="max-w-sm">
          <h1 className="text-xl font-bold text-piedra-900">No encontramos esta plazoleta</h1>
          <p className="mt-2 text-piedra-600">
            Puede que el enlace esté mal escrito. Pídele ayuda a alguien del personal.
          </p>
        </div>
      </div>
    )
  }

  const lote = data.food_court

  if (local && data.locals.some((l) => l.slug === local)) {
    return (
      <MenuPublico
        key={local}
        lote={{
          slug,
          nombre: lote.name,
          local,
          mesa: data.table,
          pideCodigo: data.table_code_required,
          abrirCarrito: params.get('ver') === 'pedido',
          onVolver: () => ir({}),
        }}
      />
    )
  }

  // Lo que ya lleva el pedido: vive en el móvil, igual que dentro de cada carta.
  const pedido = leer<{ cantidad: number; local?: { slug: string } }[]>(
    `carrito:lote:${slug}:${codigoMesa}`,
    [],
  )
  const platos = pedido.reduce((s, l) => s + l.cantidad, 0)
  const ultimoLocal = [...pedido].reverse().find((l) => l.local)?.local?.slug
  const codigo = data.table_code_required ? leer<string | null>(`codigo:lote:${slug}:${codigoMesa}`, null) : null

  return (
    <MotionConfig reducedMotion="user">
      <div style={variablesDeCarta(lote.brand_color)} className="carta-del-local min-h-dvh bg-piedra-50">
        <header
          className="px-5 pb-7 pt-9"
          style={{
            background: 'var(--marca-pura, var(--color-marca-700))',
            color: 'var(--tinta-marca, #ffffff)',
          }}
        >
          <div className="mx-auto flex max-w-2xl items-end gap-4">
            {lote.logo_url && (
              <img
                src={lote.logo_url}
                alt=""
                className="h-16 w-16 shrink-0 rounded-2xl bg-white/95 object-contain p-1.5"
              />
            )}
            <div className="min-w-0 flex-1">
              <h1 className="text-[2rem] font-extrabold leading-[1.05]" style={{ letterSpacing: '-0.03em' }}>
                {lote.name}
              </h1>
              {lote.address && <p className="mt-1.5 truncate text-sm font-medium">{lote.address}</p>}
            </div>
          </div>

          {data.table && (
            <div className="mx-auto mt-6 max-w-2xl">
              <p
                className="inline-flex items-baseline gap-2.5 rounded-full border px-4 py-1.5"
                style={{ borderColor: 'color-mix(in srgb, var(--tinta-marca, #fff) 45%, transparent)' }}
              >
                <span className="text-micro font-semibold uppercase" style={{ letterSpacing: '0.16em' }}>
                  Mesa
                </span>
                <span className="cifras text-lg font-bold">{data.table.number}</span>
              </p>
            </div>
          )}
        </header>

        {lote.cover_url && (
          <img src={lote.cover_url} alt="" className="h-40 w-full object-cover sm:h-56" />
        )}

        <main className="mx-auto max-w-2xl px-5 pb-36 pt-7">
          {codigo && (
            <div className="mb-5">
              <CodigoCompartir codigo={codigo} />
            </div>
          )}

          {!data.table && (
            <p className="mb-6 rounded-xl border border-atencion/40 bg-white p-4 text-sm text-piedra-700">
              <strong className="font-semibold">Puedes ver las cartas, pero no pedir.</strong> Escanea el
              código de tu mesa para hacerlo.
            </p>
          )}

          <h2 className="text-lg font-bold text-piedra-900">¿Qué se te antoja?</h2>
          <p className="mt-1 text-sm text-piedra-600">
            Pide de varios locales en un solo pedido: a cada cocina le llega lo suyo y cada local te
            cobra lo suyo.
          </p>

          {data.locals.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-dashed border-piedra-300 p-10 text-center text-piedra-600">
              Todavía no hay locales abiertos en esta plazoleta.
            </p>
          ) : (
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {data.locals.map((l, i) => (
                <motion.li
                  key={l.slug}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                >
                  <button
                    type="button"
                    onClick={() => ir({ local: l.slug })}
                    className="alzado flex min-h-20 w-full items-center gap-4 rounded-2xl border border-piedra-200 bg-white p-4 text-left"
                  >
                    <InicialLocal local={l} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-piedra-900">{l.name}</span>
                      <span className="block text-sm text-piedra-600">Ver carta</span>
                    </span>
                    <span aria-hidden="true" className="text-piedra-500">
                      →
                    </span>
                  </button>
                </motion.li>
              ))}
            </ul>
          )}

          <p className="pt-10 text-center text-xs text-piedra-500">Con tecnología de Talva</p>
        </main>

        {platos > 0 && ultimoLocal && (
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-piedra-200 bg-white/95 px-5 py-3 backdrop-blur">
            <button
              type="button"
              onClick={() => ir({ local: ultimoLocal, ver: 'pedido' })}
              className="mx-auto flex min-h-12 w-full max-w-2xl items-center justify-between rounded-xl bg-marca-600 px-5 font-semibold text-white"
            >
              <span>Ver mi pedido</span>
              <span className="cifras">
                {platos} {platos === 1 ? 'plato' : 'platos'}
              </span>
            </button>
          </div>
        )}
      </div>
    </MotionConfig>
  )
}

/** El logo del local o, sin él, su inicial sobre su propio color. */
function InicialLocal({ local }: { local: LocalPub }) {
  if (local.logo_url) {
    return (
      <img
        src={local.logo_url}
        alt=""
        className="h-14 w-14 shrink-0 rounded-xl border border-piedra-100 object-contain p-1"
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      style={variablesDeCarta(local.brand_color)}
      className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-marca-100 text-xl font-bold text-marca-800"
    >
      {local.name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

function leer<T>(clave: string, inicial: T): T {
  try {
    const guardado = localStorage.getItem(clave)
    return guardado ? (JSON.parse(guardado) as T) : inicial
  } catch {
    return inicial
  }
}
