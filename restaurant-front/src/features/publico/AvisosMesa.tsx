import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { LlamarMesaPub, TipoAviso } from '../../api/tipos'
import { falloDeMesa, publico, textoDeFallo } from './clientePublico'

/** El código, a la vista de quien ya está dentro para que lo pase a su mesa. */
export function CodigoCompartir({ codigo }: { codigo: string }) {
  return (
    <p className="text-center text-sm text-piedra-600">
      Código de la mesa: <strong className="cifras font-bold text-piedra-900">{codigo}</strong> —
      compártelo con tu mesa
    </p>
  )
}

/**
 * Llamar al mesero y pedir la cuenta.
 *
 * El aviso vigente lo dice el estado de la mesa, no este móvil: si lo pidió otro
 * comensal también sale como hecho.
 */
export function BotonesAviso({
  base,
  codigoMesa,
  codigo,
  aviso,
  onCodigoRechazado,
}: {
  /** `/menu/{local}` o `/lote/{lote}`: de quién es la mesa. */
  base: string
  codigoMesa: string
  codigo: string | null
  aviso: TipoAviso | null
  onCodigoRechazado: (usado: string | null) => void
}) {
  const cliente = useQueryClient()
  const claveMesa = ['estado-mesa', base, codigoMesa]

  const llamar = useMutation({
    mutationFn: async (type: TipoAviso) =>
      (
        await publico.post<LlamarMesaPub>(`${base}/mesa/${codigoMesa}/llamar`, {
          type,
          code: codigo,
        })
      ).data,
    onSuccess: ({ call_type }) => {
      // Se pinta ya, sin esperar al siguiente sondeo.
      cliente.setQueriesData<object>({ queryKey: claveMesa }, (previo) =>
        previo ? { ...previo, call_type } : previo,
      )
      void cliente.invalidateQueries({ queryKey: claveMesa })
    },
    onError: (error) => {
      if (falloDeMesa(error).tipo === 'codigo') onCodigoRechazado(codigo)
    },
  })

  const clase =
    'min-h-12 rounded-xl border border-piedra-300 px-3 text-sm font-semibold text-piedra-800 disabled:bg-piedra-100 disabled:text-piedra-600'

  return (
    <div className="mb-3">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => llamar.mutate('waiter')}
          // Con la cuenta pedida el mesero ya viene: el servidor no la pisa.
          disabled={llamar.isPending || aviso !== null}
          className={clase}
        >
          {aviso === 'waiter' ? 'Mesero avisado' : 'Llamar al mesero'}
        </button>
        <button
          type="button"
          onClick={() => llamar.mutate('bill')}
          disabled={llamar.isPending || aviso === 'bill'}
          className={clase}
        >
          {aviso === 'bill' ? 'Cuenta pedida' : 'Pedir la cuenta'}
        </button>
      </div>

      {llamar.isError && (
        <p role="alert" className="mt-2 text-center text-sm text-cancelado">
          {textoDeFallo(falloDeMesa(llamar.error), 'No pudimos avisar. Inténtalo otra vez.')}
        </p>
      )}
    </div>
  )
}
