import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cargaCocina, gestionAjustes, type CargaCocina } from '../../api/gestion'

export function useCargaCocina() {
  return useQuery({ queryKey: ['carga-cocina'], queryFn: cargaCocina.leer, refetchInterval: 60_000 })
}

/** «Saturada · salen en 24 min»: lo que se lee de lejos en la cocina. */
export function resumenCarga(c: CargaCocina): string {
  const nivel = { normal: 'Ritmo normal', cargada: 'Cocina cargada', saturada: 'Cocina saturada' }[c.level]
  const tiempo = c.avg_ready_minutes !== null ? ` · salen en ${Math.round(c.avg_ready_minutes)} min` : ''

  return `${nivel}${tiempo}`
}

/**
 * Aviso del panel de inicio: cuando la cocina se atasca, o mientras el menú
 * exprés sigue encendido, para que no se quede así olvidado toda la noche.
 * Encenderlo es una decisión del dueño, nunca automática.
 */
export default function AvisoCarga() {
  const carga = useCargaCocina()
  const clienteQuery = useQueryClient()

  const exprés = useMutation({
    mutationFn: (encender: boolean) => gestionAjustes.guardar({ settings: { express_mode: encender } }),
    onSuccess: () => {
      clienteQuery.invalidateQueries({ queryKey: ['carga-cocina'] })
      clienteQuery.invalidateQueries({ queryKey: ['ajustes'] })
    },
  })

  const c = carga.data
  if (!c || (c.level === 'normal' && !c.express)) return null

  const saturada = c.level === 'saturada'

  return (
    <section
      aria-label="Carga de la cocina"
      className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border-l-4 bg-white py-3 pr-3 pl-4 ${
        saturada ? 'border-urgente' : c.level === 'cargada' ? 'border-atencion' : 'border-piedra-300'
      }`}
    >
      <span className="min-w-0">
        <span className={`block font-semibold ${saturada ? 'text-urgente' : 'text-piedra-900'}`}>
          {resumenCarga(c)}
        </span>
        <span className="block text-sm text-piedra-600">
          {c.queue} en cola
          {c.oldest_minutes !== null ? `, el más viejo lleva ${c.oldest_minutes} min` : ''}.{' '}
          {c.express
            ? `Menú exprés encendido: la carta no muestra platos de más de ${c.express_max_minutes} min.`
            : `Con el menú exprés la carta esconde los platos de más de ${c.express_max_minutes} min.`}
        </span>
      </span>

      <button
        onClick={() => exprés.mutate(!c.express)}
        disabled={exprés.isPending}
        className={`min-h-11 shrink-0 rounded-xl px-4 text-sm font-semibold ${
          c.express
            ? 'text-piedra-700 ring-1 ring-piedra-300 hover:bg-piedra-100'
            : 'bg-marca-600 text-white hover:bg-marca-700'
        }`}
      >
        {c.express ? 'Apagar menú exprés' : 'Encender menú exprés'}
      </button>
    </section>
  )
}
