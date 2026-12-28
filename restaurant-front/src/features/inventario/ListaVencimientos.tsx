import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { gestionInventario } from '../../api/gestion'
import { interpretarError } from '../../api/client'
import { AvisoError, Vacio } from '../../components/ui'
import { dinero } from '../../lib/formato'

function cuando(dias: number): string {
  if (dias < 0) return dias === -1 ? 'venció ayer' : `venció hace ${-dias} días`
  if (dias === 0) return 'vence hoy'
  if (dias === 1) return 'vence mañana'
  return `vence en ${dias} días`
}

/**
 * Lo que vence en la próxima semana, lo vencido arriba.
 *
 * Solo aparecen los lotes que entraron con fecha. Las salidas ya gastan primero
 * lo que vence antes (FEFO), así que esta lista es lo que la cocina debería
 * sacar hoy, o tirar si ya pasó.
 */
export default function ListaVencimientos({ moneda }: { moneda: string }) {
  const clienteQuery = useQueryClient()
  const lotes = useQuery({ queryKey: ['vencimientos'], queryFn: () => gestionInventario.vencimientos(7) })

  const tirar = useMutation({
    mutationFn: gestionInventario.tirarLote,
    onSuccess: () => {
      clienteQuery.invalidateQueries({ queryKey: ['vencimientos'] })
      clienteQuery.invalidateQueries({ queryKey: ['ingredientes'] })
      clienteQuery.invalidateQueries({ queryKey: ['merma-mes'] })
      clienteQuery.invalidateQueries({ queryKey: ['movimientos'] })
    },
  })

  if (lotes.isLoading) return <div className="h-24 animate-pulse rounded-2xl bg-piedra-100" />

  const lista = lotes.data?.batches ?? []

  if (lista.length === 0) {
    return (
      <Vacio
        titulo="Nada vence esta semana"
        texto="Al registrar una entrada, pon la fecha de vencimiento: así se gasta primero lo más viejo y aquí aparece antes de que se pierda."
      />
    )
  }

  return (
    <section>
      {tirar.error && (
        <div className="mb-3">
          <AvisoError mensaje={interpretarError(tirar.error).mensaje} />
        </div>
      )}

      <p className="cifras mb-4 text-sm text-piedra-600">
        Vale {dinero(lotes.data?.total_value ?? 0, moneda)} lo que vence en 7 días o ya venció.
      </p>

      <ul className="divide-y divide-piedra-200 overflow-hidden rounded-2xl border border-piedra-200 bg-white">
        {lista.map((l) => {
          const vencido = l.days_left < 0

          return (
            <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-piedra-900">{l.name}</p>
                <p className={`cifras text-sm ${vencido || l.days_left === 0 ? 'font-semibold text-cancelado' : 'text-piedra-600'}`}>
                  Quedan {l.remaining} {l.unit} · {cuando(l.days_left)}
                </p>
              </div>
              <span className="cifras text-sm text-piedra-600">{dinero(l.value, moneda)}</span>
              {vencido && (
                <button
                  onClick={() => tirar.mutate(l.id)}
                  disabled={tirar.isPending}
                  className="min-h-11 rounded-xl px-3 text-sm font-semibold text-cancelado ring-1 ring-cancelado/40 hover:bg-cancelado-suave"
                >
                  Tirar como merma
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
