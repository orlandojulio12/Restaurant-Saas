import { useQueryClient } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { interpretarError } from '../api/client'
import { useColaPedidos } from '../lib/colaPedidos'
import { dinero } from '../lib/formato'
import { useSesion } from '../features/auth/SesionContext'

/**
 * Los pedidos tomados sin señal, a la vista en todo el panel.
 *
 * Mientras esperan, el mesero tiene que saber que la cocina aún no los tiene:
 * si no, el cliente espera un plato que nadie está haciendo. Y uno que el
 * servidor rechazó al volver (el plato se agotó, la mesa se cerró) no puede
 * desaparecer en silencio: se queda hasta que alguien lo descarte.
 */
export default function ColaPedidos() {
  const { enCola, fallidos } = useColaPedidos()
  const { sesion } = useSesion()
  const clienteQuery = useQueryClient()
  const moneda = sesion?.restaurante.currency ?? 'COP'

  if (enCola.length === 0 && fallidos.length === 0) return null

  return (
    <div className="space-y-2 px-4 pt-3 lg:px-8">
      {enCola.length > 0 && (
        <section role="status" className="rounded-2xl bg-pendiente-suave px-4 py-3 text-sm text-piedra-900">
          <p className="font-semibold">
            {enCola.length === 1
              ? '1 pedido espera señal para salir a cocina'
              : `${enCola.length} pedidos esperan señal para salir a cocina`}
          </p>
          <ul className="mt-1 space-y-0.5">
            {enCola.map((m) => (
              <li key={m.mutationId} className="flex justify-between gap-3">
                <span>
                  {m.state.variables?.resumen.destino} · {m.state.variables?.resumen.unidades} art.
                </span>
                <span className="cifras font-semibold">{dinero(m.state.variables?.resumen.total ?? 0, moneda)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {fallidos.map((m) => (
        <section
          key={m.mutationId}
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cancelado-suave px-4 py-2 text-sm text-cancelado"
        >
          <p className="min-w-0 flex-1 py-1">
            <span className="font-semibold">No se envió el pedido de {m.state.variables?.resumen.destino}.</span>{' '}
            {motivo(m.state.error)}
          </p>
          <button
            onClick={() => clienteQuery.getMutationCache().remove(m)}
            className="min-h-11 rounded-lg px-3 font-semibold underline"
          >
            Descartar
          </button>
        </section>
      ))}
    </div>
  )
}

/**
 * Por qué no salió. Un agotado se dice con lo que hay que hacer: aquí no hay
 * carrito que corregir, así que se toma otra vez sin eso.
 */
function motivo(error: unknown): string {
  const datos = error instanceof AxiosError ? (error.response?.data as Record<string, unknown> | undefined) : undefined

  if (datos?.error === 'agotado') {
    const agotados = [...((datos.products as string[]) ?? []), ...((datos.additionals as string[]) ?? [])]
    return `Se agotó ${agotados.join(', ')}. Tómalo de nuevo sin eso.`
  }

  return `${interpretarError(error).mensaje} Si hace falta, tómalo de nuevo.`
}
