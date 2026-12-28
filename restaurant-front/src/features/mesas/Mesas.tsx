import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, interpretarError } from '../../api/client'
import { gestionAjustes, gestionSala } from '../../api/gestion'
import type { Mesa } from '../../api/tipos'
import { AvisoError } from '../../components/ui'
import { useAvisoSonoro } from '../../lib/avisoSonoro'
import { dinero, ESTADOS, minutosDesde, transcurrido } from '../../lib/formato'
import { useSesion } from '../auth/SesionContext'
import { useCanalMesas } from './useCanalMesas'

/**
 * Plano de mesas.
 *
 * Es la primera pantalla del mesero, y la pregunta que trae al abrirla es
 * siempre la misma: ¿qué mesa necesita algo *ahora*? Por eso las tarjetas
 * gritan estado y tiempo de espera antes que número, y las que llevan
 * demasiado rato se marcan solas.
 */
export default function Mesas() {
  const { sesion, puede } = useSesion()
  const moneda = sesion?.restaurante.currency ?? 'COP'
  const plazoleta = sesion?.restaurante.food_court
  const clienteQuery = useQueryClient()
  const sonar = useAvisoSonoro()

  const { data: ajustes } = useQuery({ queryKey: ['ajustes'], queryFn: gestionAjustes.leer })

  useCanalMesas(sesion?.restaurante.id, () => {
    if (ajustes?.settings.notify_sound ?? true) sonar()
  })

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['mesas'],
    queryFn: async () => (await api.get<Mesa[]>('/tables')).data,
    // Se refresca sola: la mesa la puede ocupar otro mesero desde su móvil.
    refetchInterval: 20_000,
    // Un local de plazoleta no tiene mesas propias que pedir.
    enabled: !plazoleta,
  })

  const refrescar = () => clienteQuery.invalidateQueries({ queryKey: ['mesas'] })
  const atender = useMutation({ mutationFn: gestionSala.atender, onSettled: refrescar })
  const reiniciar = useMutation({ mutationFn: gestionSala.reiniciarCodigo, onSettled: refrescar })
  const fallo = atender.error ?? reiniciar.error

  // La consulta no repinta si nada cambió, y los minutos del aviso se quedarían
  // parados entre un evento y otro.
  const [, setTic] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTic((t) => t + 1), 30_000)
    return () => clearInterval(id)
  }, [])

  // Hasta que exista la sala compartida. El pedido nuevo sigue a mano: la barra
  // y lo de llevar no necesitan mesa.
  if (plazoleta) {
    return (
      <div className="p-4 lg:p-6">
        <Cabecera />
        <div className="rounded-2xl border border-dashed border-piedra-300 p-10 text-center">
          <p className="mx-auto max-w-sm font-semibold text-piedra-800">
            Las mesas son de {plazoleta.name}. La sala compartida llega pronto.
          </p>
        </div>
      </div>
    )
  }

  if (isLoading) return <Cargando />
  if (isError) return <Fallo onReintentar={refetch} />

  const mesas = data ?? []
  const ocupadas = mesas.filter((m) => m.status === 'occupied').length
  const porZona = agruparPorZona(mesas)

  return (
    <div className="p-4 lg:p-6">
      <Cabecera resumen={`${ocupadas} de ${mesas.length} ocupadas`} />

      {fallo && (
        <div className="mb-4">
          <AvisoError mensaje={interpretarError(fallo).mensaje} />
        </div>
      )}

      {mesas.length === 0 && (
        <Vacio
          titulo="Todavía no hay mesas"
          texto="Crea las mesas de tu local para empezar a tomar pedidos."
          accion={{ a: '/ajustes/mesas', texto: 'Crear mesas' }}
        />
      )}

      {porZona.map(([zona, deLaZona]) => (
        <section key={zona} className="mb-7">
          {porZona.length > 1 && (
            <h2 className="mb-2.5 text-sm font-semibold tracking-wide text-piedra-500 uppercase">
              {zona}
            </h2>
          )}

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {deLaZona.map((mesa) => (
              <li key={mesa.id}>
                <TarjetaMesa
                  mesa={mesa}
                  moneda={moneda}
                  onAtender={() => {
                    reiniciar.reset()
                    atender.mutate(mesa.id)
                  }}
                  atendiendo={atender.isPending && atender.variables === mesa.id}
                  // La caja ve el código pero no lo reinicia: el backend le daría 403.
                  onReiniciar={
                    puede(['admin', 'waiter'])
                      ? () => {
                          if (
                            confirm(
                              `¿Reiniciar el código de la mesa ${mesa.number}? El actual deja de servir.`,
                            )
                          ) {
                            atender.reset()
                            reiniciar.mutate(mesa.id)
                          }
                        }
                      : undefined
                  }
                  reiniciando={reiniciar.isPending && reiniciar.variables === mesa.id}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function Cabecera({ resumen }: { resumen?: string }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-piedra-900">Mesas</h1>
        {resumen && <p className="text-sm text-piedra-500">{resumen}</p>}
      </div>

      <Link
        to="/pedidos/nuevo"
        className="min-h-11 rounded-xl bg-marca-600 px-4 py-2.5 text-sm font-semibold
                   text-white transition hover:bg-marca-700"
      >
        + Nuevo pedido
      </Link>
    </header>
  )
}

function TarjetaMesa({
  mesa,
  moneda,
  onAtender,
  atendiendo,
  onReiniciar,
  reiniciando,
}: {
  mesa: Mesa
  moneda: string
  onAtender: () => void
  atendiendo: boolean
  /** Sin él, el rol no puede reiniciar y el botón no sale. */
  onReiniciar?: () => void
  reiniciando: boolean
}) {
  const pedido = mesa.active_order
  const espera = pedido?.elapsed_min ?? null

  // Con el QR cada comensal abre su propio pedido, así que una mesa puede
  // tener varios. El dinero que se muestra es el de la mesa entera: enseñar el
  // de uno solo hacía que el mesero fuera a cobrar la tercera parte.
  const cuantos = mesa.active_orders_count ?? (pedido ? 1 : 0)
  const totalMesa = mesa.active_total ?? pedido?.total ?? '0'

  // Umbrales de atención: a los 20 minutos algo va lento, a los 35 hay que ir.
  const urgente = espera !== null && espera >= 35
  const lenta = espera !== null && espera >= 20 && !urgente

  // Una propuesta sin confirmar manda sobre el reloj: es lo único de esta
  // pantalla que espera a que el mesero haga algo.
  const porConfirmar = pedido?.status === 'proposed'

  // Un aviso del comensal pesa más que cualquier otra señal de la tarjeta.
  const borde = mesa.call_type === 'bill'
    ? 'border-urgente ring-2 ring-urgente/30'
    : mesa.call_type === 'waiter'
    ? 'border-atencion ring-2 ring-atencion/30'
    : porConfirmar
    ? 'border-camino ring-2 ring-camino/25'
    : urgente
      ? 'border-urgente ring-2 ring-urgente/20'
      : lenta
        ? 'border-atencion'
        : mesa.status === 'occupied'
          ? 'border-marca-300'
          : 'border-piedra-200'

  return (
    // Los botones van fuera del enlace: un control dentro de otro no es HTML
    // válido y el toque acabaría abriendo el pedido.
    <div className={`alzado flex h-full flex-col rounded-2xl border-2 bg-white ${borde}`}>
      <Link
        to={pedido ? `/pedidos/${pedido.id}` : `/pedidos/nuevo?mesa=${mesa.id}`}
        className="flex min-h-32 flex-1 flex-col justify-between rounded-2xl p-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="text-xl font-bold text-piedra-900">{mesa.number}</span>
          <EstadoMesa mesa={mesa} />
        </div>

        {pedido ? (
          <div className="mt-2">
            <p className="cifras text-sm font-semibold text-piedra-800">
              {dinero(totalMesa, moneda)}
            </p>
            {porConfirmar && (
              <p className="mt-0.5 text-xs font-semibold text-camino">
                El cliente ya pidió · confirma
              </p>
            )}
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-piedra-500">
              {cuantos > 1 ? (
                <span className="cifras font-semibold text-piedra-700">{cuantos} pedidos</span>
              ) : (
                <span className="cifras">{pedido.items_count} art.</span>
              )}
              <span aria-hidden>·</span>
              <span
                className={`cifras font-semibold ${
                  urgente
                    ? 'text-urgente'
                    : lenta
                      ? 'text-atencion'
                      : ''
                }`}
              >
                {transcurrido(espera)}
              </span>
            </p>
          </div>
        ) : (
          <p className="mt-2 text-xs text-piedra-500">
            {mesa.capacity} puestos · toca para pedir
          </p>
        )}
      </Link>

      {mesa.call_type && (
        <div className="border-t border-piedra-200 px-3.5 py-2.5">
          <p className="mb-1.5 text-xs text-piedra-600">
            Hace{' '}
            <span className="cifras font-semibold">
              {transcurrido(minutosDesde(mesa.called_at))}
            </span>
          </p>
          <button
            onClick={onAtender}
            disabled={atendiendo}
            className="min-h-11 w-full rounded-xl bg-piedra-900 px-3 text-sm font-semibold
                       text-white transition hover:bg-piedra-800 disabled:opacity-40"
          >
            Atendido
          </button>
        </div>
      )}

      {mesa.session_code && (
        <div className="border-t border-piedra-200 px-3.5 py-1.5">
          <p className="py-1 text-xs text-piedra-600">
            Código{' '}
            <span className="cifras text-base font-bold tracking-widest text-piedra-900">
              {mesa.session_code}
            </span>
          </p>
          {onReiniciar && (
            <button
              onClick={onReiniciar}
              disabled={reiniciando}
              className="min-h-11 w-full rounded-xl border border-piedra-300 px-2 text-xs
                         font-semibold text-piedra-700 transition hover:bg-piedra-100
                         disabled:opacity-40"
            >
              Reiniciar código
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function EstadoMesa({ mesa }: { mesa: Mesa }) {
  // Gana lo más urgente: primero lo que el comensal está reclamando, después lo
  // que espera confirmación, luego por dónde va su pedido —"Listo" manda a
  // recoger el plato— y solo al final cómo está la mesa.
  const senal =
    mesa.call_type === 'bill'
      ? { texto: 'Quiere pagar', clase: 'bg-urgente text-white' }
      : mesa.call_type === 'waiter'
        ? { texto: 'Llama', clase: 'bg-atencion text-white' }
        : mesa.active_order?.status === 'proposed'
          ? { texto: 'Pide', clase: 'bg-camino-suave text-camino' }
          : null

  if (senal) {
    return (
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${senal.clase}`}>
        {senal.texto}
      </span>
    )
  }

  if (mesa.active_order) {
    const e = ESTADOS[mesa.active_order.status]

    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]
                    font-semibold ${e.clase}`}
      >
        <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${e.punto}`} />
        {e.etiqueta}
      </span>
    )
  }

  const libre = {
    available: { texto: 'Libre', clase: 'bg-piedra-100 text-piedra-600' },
    occupied: { texto: 'Ocupada', clase: 'bg-marca-100 text-marca-800' },
    reserved: { texto: 'Reservada', clase: 'bg-camino-suave text-camino' },
    disabled: { texto: 'Fuera de uso', clase: 'bg-piedra-200 text-piedra-500' },
  }[mesa.status]

  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${libre.clase}`}>
      {libre.texto}
    </span>
  )
}

function agruparPorZona(mesas: Mesa[]): [string, Mesa[]][] {
  const mapa = new Map<string, Mesa[]>()

  for (const mesa of mesas) {
    const zona = mesa.zone?.name ?? 'Sin zona'
    mapa.set(zona, [...(mapa.get(zona) ?? []), mesa])
  }

  return [...mapa.entries()]
}

function Cargando() {
  return (
    <div className="p-4 lg:p-6">
      <div className="mb-5 h-8 w-32 animate-pulse rounded-lg bg-piedra-200" />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 8 }).map((_, i) => (
          <li key={i} className="h-32 animate-pulse rounded-2xl bg-piedra-200" />
        ))}
      </ul>
    </div>
  )
}

function Fallo({ onReintentar }: { onReintentar: () => void }) {
  return (
    <div className="p-6 text-center">
      <p className="mb-3 text-piedra-700">No se pudieron cargar las mesas.</p>
      <button
        onClick={onReintentar}
        className="min-h-11 rounded-xl bg-piedra-900 px-4 font-semibold text-white"
      >
        Reintentar
      </button>
    </div>
  )
}

function Vacio({
  titulo,
  texto,
  accion,
}: {
  titulo: string
  texto: string
  accion: { a: string; texto: string }
}) {
  return (
    <div className="rounded-2xl border border-dashed border-piedra-300 p-10 text-center">
      <p className="font-semibold text-piedra-800">{titulo}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-piedra-500">{texto}</p>
      <Link
        to={accion.a}
        className="mt-4 inline-block min-h-11 rounded-xl bg-marca-600 px-4 py-2.5
                   font-semibold text-white"
      >
        {accion.texto}
      </Link>
    </div>
  )
}
