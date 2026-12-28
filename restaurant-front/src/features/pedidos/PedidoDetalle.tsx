import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { interpretarError } from '../../api/client'
import { pedidosApi } from '../../api/pedidos'
import type { EstadoPedido } from '../../api/tipos'
import {
  dinero,
  ESTADOS,
  METODOS_PAGO,
  minutosDesde,
  SIGUIENTES,
  TIPOS,
  transcurrido,
} from '../../lib/formato'
import { useSesion } from '../auth/SesionContext'
import { claseEntrada } from '../../components/ui'

/** Qué palabra usar para cada avance, desde el punto de vista de quien pulsa. */
const ACCION: Record<EstadoPedido, string> = {
  proposed: 'Confirmar y enviar a cocina',
  pending: 'Empezar a preparar',
  preparing: 'Marcar listo',
  ready: 'Entregar',
  on_the_way: 'Marcar entregado',
  delivered: 'Cerrar',
  closed: '',
  cancelled: 'Cancelar',
}

export default function PedidoDetalle() {
  const { id } = useParams()
  const pedidoId = Number(id)
  const { sesion, puede } = useSesion()
  const moneda = sesion?.restaurante.currency ?? 'COP'
  // La línea que se está dividiendo y los nombres escritos.
  const [dividiendo, setDividiendo] = useState<number | null>(null)
  const [nombres, setNombres] = useState('')
  const clienteQuery = useQueryClient()
  const navegar = useNavigate()

  const { data: pedido, isLoading, isError } = useQuery({
    queryKey: ['pedido', pedidoId],
    queryFn: () => pedidosApi.ver(pedidoId),
    enabled: Number.isFinite(pedidoId),
  })

  const avanzar = useMutation({
    mutationFn: (estado: EstadoPedido) => pedidosApi.cambiarEstado(pedidoId, estado),
    onSuccess: () => {
      clienteQuery.invalidateQueries({ queryKey: ['pedido', pedidoId] })
      clienteQuery.invalidateQueries({ queryKey: ['mesas'] })
      clienteQuery.invalidateQueries({ queryKey: ['pedidos'] })
    },
  })

  const dividir = useMutation({
    mutationFn: (lineaId: number) =>
      pedidosApi.dividirPlato(
        pedidoId,
        lineaId,
        nombres.split(',').map((n) => n.trim()).filter(Boolean),
      ),
    onSuccess: () => {
      setDividiendo(null)
      setNombres('')
      clienteQuery.invalidateQueries({ queryKey: ['pedido', pedidoId] })
      clienteQuery.invalidateQueries({ queryKey: ['mesas'] })
      clienteQuery.invalidateQueries({ queryKey: ['pedidos'] })
    },
  })

  if (isLoading) {
    return <div className="p-6 text-sm text-piedra-500">Cargando pedido…</div>
  }

  if (isError || !pedido) {
    return (
      <div className="p-6 text-center">
        <p className="mb-3 text-piedra-700">No se encontró el pedido.</p>
        <Link to="/mesas" className="font-semibold text-marca-700 underline underline-offset-4">
          Volver a mesas
        </Link>
      </div>
    )
  }

  const estado = ESTADOS[pedido.status]
  const espera = minutosDesde(pedido.created_at)
  const siguientes = SIGUIENTES[pedido.status]
  const avance = siguientes.filter((s) => s !== 'cancelled')
  const puedeCancelar = siguientes.includes('cancelled')
  // Igual que el backend: mesa, confirmado y sin cobrar; la cocina no divide.
  const puedeDividir =
    puede(['admin', 'waiter', 'cashier']) &&
    Boolean(pedido.table) &&
    !['proposed', 'closed', 'cancelled'].includes(pedido.status)

  return (
    <div className="mx-auto max-w-2xl p-4 lg:p-6">
      <button
        onClick={() => navegar(-1)}
        className="mb-2 min-h-11 text-sm font-medium text-piedra-500 hover:text-piedra-800"
      >
        ← Volver
      </button>

      <header className="mb-5 rounded-2xl border border-piedra-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-piedra-900">
              {pedido.table ? `Mesa ${pedido.table.number}` : TIPOS[pedido.type]}
            </h1>
            <p className="cifras mt-0.5 text-sm text-piedra-500">
              Pedido #{pedido.id} · {TIPOS[pedido.type]} · {transcurrido(espera)}
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm
                        font-semibold ${estado.clase}`}
          >
            <span aria-hidden className={`h-2 w-2 rounded-full ${estado.punto}`} />
            {estado.etiqueta}
          </span>
        </div>

        {pedido.status === 'proposed' && (
          <p className="mt-3 rounded-lg bg-camino-suave px-3 py-2 text-sm text-camino">
            Lo armó el cliente desde el QR de la mesa. Revísalo con él y confírmalo para que
            baje a cocina.
          </p>
        )}

        {pedido.delivery_address && (
          <p className="mt-3 text-sm text-piedra-600">📍 {pedido.delivery_address}</p>
        )}
        {pedido.notes && (
          <p className="mt-2 rounded-lg bg-pendiente-suave px-3 py-2 text-sm
                        text-pendiente">
            {pedido.notes}
          </p>
        )}
      </header>

      <ul className="mb-5 flex flex-col gap-2">
        {pedido.items.map((linea) => (
          <li key={linea.id} className="rounded-xl border border-piedra-200 bg-white p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-piedra-900">
                  <span className="cifras mr-1.5 text-piedra-500">
                    {linea.is_share ? `1/${linea.shared_parts}` : `${linea.quantity}×`}
                  </span>
                  {linea.product_name}
                </p>
                {linea.shared_parts && !linea.is_share && (
                  <p className="mt-0.5 text-sm text-piedra-600">Dividido entre {linea.shared_parts}</p>
                )}
                {(linea.additionals ?? []).length > 0 && (
                  <p className="mt-0.5 text-sm text-piedra-500">
                    {linea.additionals!.map((a) => a.additional_name).join(', ')}
                  </p>
                )}
                {linea.notes && (
                  <p className="mt-0.5 text-sm italic text-pendiente">
                    {linea.notes}
                  </p>
                )}
              </div>
              <span className="cifras shrink-0 font-semibold text-piedra-900">
                {dinero(linea.subtotal, moneda)}
              </span>
            </div>

            {puedeDividir && !linea.shared_parts && Number(linea.quantity) > 0 && (
              dividiendo === linea.id ? (
                <form
                  className="mt-3 flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    dividir.mutate(linea.id)
                  }}
                >
                  <label className="text-sm font-medium text-piedra-800" htmlFor={`dividir-${linea.id}`}>
                    ¿Con quién lo comparte{pedido.diner_name ? ` ${pedido.diner_name}` : ''}? Nombres separados por coma
                  </label>
                  <input
                    id={`dividir-${linea.id}`}
                    autoFocus
                    value={nombres}
                    onChange={(e) => setNombres(e.target.value)}
                    placeholder="Luis, Marta"
                    className={claseEntrada}
                  />
                  {dividir.error && (
                    <p role="alert" className="text-sm text-cancelado">{interpretarError(dividir.error).mensaje}</p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={!nombres.trim() || dividir.isPending}
                      className="min-h-11 flex-1 rounded-xl bg-marca-600 px-3 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      {dividir.isPending ? 'Dividiendo…' : 'Dividir en partes iguales'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDividiendo(null)}
                      className="min-h-11 rounded-xl px-3 text-sm font-semibold text-piedra-700 ring-1 ring-piedra-300"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  onClick={() => {
                    dividir.reset()
                    setNombres('')
                    setDividiendo(linea.id)
                  }}
                  className="mt-1 -ml-2 min-h-11 rounded-lg px-2 text-sm font-semibold text-marca-700 hover:bg-marca-50"
                >
                  Dividir este plato
                </button>
              )
            )}
          </li>
        ))}
      </ul>

      <div className="mb-5 flex items-center justify-between rounded-2xl border border-piedra-200
                      bg-white px-5 py-4">
        <span className="font-semibold text-piedra-700">Total</span>
        <span className="cifras text-2xl font-bold text-piedra-900">
          {dinero(pedido.total, moneda)}
        </span>
      </div>

      {avanzar.isError && (
        <p
          role="alert"
          className="mb-3 rounded-lg bg-cancelado-suave px-3 py-2 text-sm
                     text-cancelado"
        >
          {interpretarError(avanzar.error).mensaje}
        </p>
      )}

      {avance.length > 0 && (
        <div className="flex flex-col gap-2">
          {avance.map((siguiente) => (
            <button
              key={siguiente}
              onClick={() => avanzar.mutate(siguiente)}
              disabled={avanzar.isPending}
              className="min-h-14 rounded-xl bg-marca-600 text-base font-semibold text-white
                         transition hover:bg-marca-700 disabled:opacity-40"
            >
              {ACCION[pedido.status] && siguiente === avance[0]
                ? ACCION[pedido.status]
                : `Marcar ${ESTADOS[siguiente].etiqueta.toLowerCase()}`}
            </button>
          ))}
        </div>
      )}

      {/* Cobrar cierra el pedido por su cuenta, así que se ofrece como camino
          principal en cuanto hay algo que cobrar y no se ha cobrado ya. */}
      {!pedido.payment && !['closed', 'cancelled'].includes(pedido.status) && (
        <Link
          to={`/pedidos/${pedido.id}/cobrar`}
          className="mt-3 flex min-h-14 items-center justify-center rounded-xl border-2
                     border-marca-600 text-base font-semibold text-marca-700
                     transition hover:bg-marca-50"
        >
          Cobrar {dinero(pedido.total, moneda)}
        </Link>
      )}

      {pedido.payment && (
        <p className="mt-3 rounded-xl bg-listo-suave px-4 py-3 text-center text-sm
                      font-semibold text-listo">
          Cobrado con {METODOS_PAGO[pedido.payment.method]} · {dinero(pedido.payment.amount, moneda)}
        </p>
      )}

      {puedeCancelar && (
        <button
          onClick={() => {
            if (confirm('¿Cancelar este pedido?')) avanzar.mutate('cancelled')
          }}
          disabled={avanzar.isPending}
          className="mt-3 min-h-12 w-full rounded-xl border border-piedra-300 font-semibold
                     text-cancelado"
        >
          Cancelar pedido
        </button>
      )}
    </div>
  )
}
