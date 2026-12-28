import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { interpretarError } from '../../api/client'
import type { MesaDePlazoleta } from '../../api/tipos'
import {
  AvisoError,
  BotonPrimario,
  BotonSecundario,
  CampoTexto,
  Hoja,
  Vacio,
} from '../../components/ui'
import { gestionPlazoleta } from './clientePlazoleta'

/** Las mesas compartidas del lote. */
export default function MesasPlazoleta() {
  const clienteQuery = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [editando, setEditando] = useState<MesaDePlazoleta | 'nueva' | null>(null)

  const mesas = useQuery({ queryKey: ['plazoleta', 'mesas'], queryFn: gestionPlazoleta.mesas })

  const refrescar = () => clienteQuery.invalidateQueries({ queryKey: ['plazoleta', 'mesas'] })

  const borrar = useMutation({
    mutationFn: gestionPlazoleta.borrarMesa,
    onSuccess: refrescar,
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  const lista = mesas.data ?? []

  return (
    <div className="flex flex-col gap-4 p-4 lg:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-piedra-900">Mesas</h1>
          <p className="text-sm text-piedra-500">
            Las comparten todos los locales; cada una lleva su propio QR.
          </p>
        </div>
        <div className="flex gap-2">
          {lista.length > 0 && (
            <Link
              to="/plazoleta/mesas/qr"
              className="flex min-h-11 items-center rounded-xl border border-piedra-300 px-4
                         text-sm font-semibold text-piedra-700 transition hover:bg-piedra-100"
            >
              Imprimir QR
            </Link>
          )}
          <BotonPrimario onClick={() => setEditando('nueva')}>+ Mesa</BotonPrimario>
        </div>
      </header>

      {error && <AvisoError mensaje={error} />}

      {mesas.isLoading ? (
        <div className="h-32 animate-pulse rounded-2xl bg-piedra-200" />
      ) : mesas.isError ? (
        <AvisoError mensaje={interpretarError(mesas.error).mensaje} />
      ) : lista.length === 0 ? (
        <Vacio
          titulo="Todavía no hay mesas"
          texto="Créalas con el mismo número que tienen en la plazoleta."
        />
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {lista.map((mesa) => (
            <li
              key={mesa.id}
              className="flex items-center justify-between gap-2 rounded-xl border
                         border-piedra-200 bg-white p-3"
            >
              <div className="min-w-0">
                <p className="truncate font-bold text-piedra-900">{mesa.number}</p>
                <p className="cifras truncate text-xs text-piedra-500">{mesa.capacity} puestos</p>
              </div>

              <div className="flex shrink-0 gap-1">
                <button
                  onClick={() => setEditando(mesa)}
                  aria-label={`Editar mesa ${mesa.number}`}
                  className="flex h-11 w-11 items-center justify-center rounded-lg
                             text-piedra-500 hover:bg-piedra-100"
                >
                  ✎
                </button>
                <button
                  onClick={() => {
                    setError(null)
                    if (confirm(`¿Eliminar la mesa ${mesa.number}?`)) borrar.mutate(mesa.id)
                  }}
                  aria-label={`Eliminar mesa ${mesa.number}`}
                  className="flex h-11 w-11 items-center justify-center rounded-lg
                             text-piedra-500 hover:bg-cancelado-suave hover:text-cancelado"
                >
                  ✕
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editando && (
        <FormMesa
          mesa={editando === 'nueva' ? null : editando}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null)
            refrescar()
          }}
        />
      )}
    </div>
  )
}

function FormMesa({
  mesa,
  onCerrar,
  onGuardado,
}: {
  mesa: MesaDePlazoleta | null
  onCerrar: () => void
  onGuardado: () => void
}) {
  const [numero, setNumero] = useState(mesa?.number ?? '')
  const [capacidad, setCapacidad] = useState(String(mesa?.capacity ?? 4))
  const [error, setError] = useState<string | null>(null)

  const guardar = useMutation({
    mutationFn: () =>
      gestionPlazoleta.guardarMesa(
        { number: numero.trim(), capacity: Number(capacidad) || 4 },
        mesa?.id,
      ),
    onSuccess: onGuardado,
    onError: (e) => {
      const fallo = interpretarError(e)
      setError(fallo.campos?.number?.[0] ?? fallo.mensaje)
    },
  })

  return (
    <Hoja titulo={mesa ? `Mesa ${mesa.number}` : 'Nueva mesa'} onCerrar={onCerrar}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          guardar.mutate()
        }}
        className="flex flex-col gap-4"
      >
        <CampoTexto
          etiqueta="Número o nombre"
          ayuda='Admite texto: "12", "A1", "Terraza-3"'
          valor={numero}
          onCambio={setNumero}
          autoFocus
        />

        <CampoTexto etiqueta="Puestos" tipo="number" valor={capacidad} onCambio={setCapacidad} />

        {error && <AvisoError mensaje={error} />}

        <div className="flex gap-2">
          <BotonSecundario type="button" onClick={onCerrar} className="flex-1">
            Cancelar
          </BotonSecundario>
          <BotonPrimario
            type="submit"
            disabled={!numero.trim() || guardar.isPending}
            className="flex-[2]"
          >
            {guardar.isPending ? 'Guardando…' : 'Guardar'}
          </BotonPrimario>
        </div>
      </form>
    </Hoja>
  )
}
