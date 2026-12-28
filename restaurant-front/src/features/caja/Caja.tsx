import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { gestionCaja, type CierreCaja } from '../../api/gestion'
import { interpretarError } from '../../api/client'
import { useSesion } from '../auth/SesionContext'
import { AvisoError, BotonPrimario, Campo, claseEntrada } from '../../components/ui'
import { dinero, etiquetaDia, hora, METODOS_PAGO } from '../../lib/formato'
import type { MetodoPago } from '../../api/tipos'

/**
 * La caja por turno, con cierre ciego.
 *
 * Mientras el turno está abierto la pantalla no dice cuánto efectivo debería
 * haber, y el backend tampoco lo manda: quien cuenta escribe lo que tiene en la
 * mano y solo entonces ve lo esperado y la diferencia. Si viera la cifra antes,
 * contaría hasta llegar a ella.
 */
export default function Caja() {
  const { sesion, puede } = useSesion()
  const moneda = sesion?.restaurante.currency ?? 'COP'
  const clienteQuery = useQueryClient()

  const turno = useQuery({ queryKey: ['caja'], queryFn: gestionCaja.actual, refetchInterval: 60_000 })
  const historial = useQuery({
    queryKey: ['caja', 'historial'],
    queryFn: gestionCaja.historial,
    enabled: puede(['admin']),
  })

  const [base, setBase] = useState('')
  const [contado, setContado] = useState('')
  const [notas, setNotas] = useState('')
  const [cierre, setCierre] = useState<CierreCaja | null>(null)

  const abrir = useMutation({
    mutationFn: () => gestionCaja.abrir(Number(base || 0)),
    onSuccess: () => {
      setBase('')
      setCierre(null)
      clienteQuery.invalidateQueries({ queryKey: ['caja'] })
    },
  })

  const cerrar = useMutation({
    mutationFn: () => gestionCaja.cerrar(turno.data!.id, Number(contado), notas),
    onSuccess: (resultado) => {
      setCierre(resultado)
      setContado('')
      setNotas('')
      clienteQuery.invalidateQueries({ queryKey: ['caja'] })
    },
  })

  const error = abrir.error ?? cerrar.error

  return (
    <div className="mx-auto max-w-2xl p-4 lg:p-6">
      <header className="mb-5">
        <h1 className="text-2xl font-bold text-piedra-900">Caja</h1>
        <p className="text-sm text-piedra-600">
          Abre el turno con la base y ciérralo contando el efectivo. Lo esperado se ve después de contar.
        </p>
      </header>

      {error && <div className="mb-4"><AvisoError mensaje={interpretarError(error).mensaje} /></div>}

      {cierre && <ResultadoCierre cierre={cierre} moneda={moneda} />}

      {turno.isLoading ? (
        <div className="h-40 animate-pulse rounded-2xl bg-piedra-100" />
      ) : turno.data ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (contado !== '') cerrar.mutate()
          }}
          className="rounded-2xl border border-piedra-200 bg-white p-5"
        >
          <p className="font-semibold text-piedra-900">Caja abierta</p>
          <p className="cifras mb-4 text-sm text-piedra-600">
            Desde las {hora(turno.data.started_at)}
            {turno.data.opened_by ? ` · la abrió ${turno.data.opened_by}` : ''} · base{' '}
            {dinero(turno.data.opening_cash, moneda)} · {turno.data.payments} cobro
            {turno.data.payments === 1 ? '' : 's'}
          </p>

          <Campo etiqueta="¿Cuánto efectivo hay en el cajón?" ayuda="contando la base">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              required
              value={contado}
              onChange={(e) => setContado(e.target.value)}
              className={`${claseEntrada} cifras text-right text-lg`}
            />
          </Campo>

          <Campo etiqueta="Nota" ayuda="(opcional)">
            <input
              value={notas}
              maxLength={255}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Ej.: salió un pago a proveedor"
              className={claseEntrada}
            />
          </Campo>

          <BotonPrimario type="submit" disabled={contado === '' || cerrar.isPending} className="mt-2 w-full">
            {cerrar.isPending ? 'Cerrando…' : 'Cerrar caja'}
          </BotonPrimario>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            abrir.mutate()
          }}
          className="rounded-2xl border border-piedra-200 bg-white p-5"
        >
          <p className="mb-4 font-semibold text-piedra-900">No hay caja abierta</p>
          <Campo etiqueta="Base en efectivo" ayuda="lo que hay en el cajón para dar vueltos">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={base}
              onChange={(e) => setBase(e.target.value)}
              placeholder="0"
              className={`${claseEntrada} cifras text-right text-lg`}
            />
          </Campo>
          <BotonPrimario type="submit" disabled={abrir.isPending} className="mt-2 w-full">
            {abrir.isPending ? 'Abriendo…' : 'Abrir caja'}
          </BotonPrimario>
        </form>
      )}

      {puede(['admin']) && (historial.data?.length ?? 0) > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-bold text-piedra-900">Cierres anteriores</h2>
          <ul className="divide-y divide-piedra-200 overflow-hidden rounded-2xl border border-piedra-200 bg-white">
            {historial.data!.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-piedra-900">
                    {etiquetaDia(c.ended_at ?? c.started_at)}, {hora(c.started_at)} – {c.ended_at ? hora(c.ended_at) : ''}
                  </p>
                  <p className="text-sm text-piedra-600">
                    {c.closed_by ?? c.opened_by}
                    {c.notes ? ` · ${c.notes}` : ''}
                  </p>
                </div>
                <Diferencia valor={c.difference} moneda={moneda} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Diferencia({ valor, moneda }: { valor: number; moneda: string }) {
  if (valor === 0) return <span className="cifras font-semibold text-listo">Cuadra</span>

  return (
    <span className={`cifras font-semibold ${valor < 0 ? 'text-cancelado' : 'text-atencion'}`}>
      {valor < 0 ? 'Falta ' : 'Sobra '}
      {dinero(Math.abs(valor), moneda)}
    </span>
  )
}

function ResultadoCierre({ cierre, moneda }: { cierre: CierreCaja; moneda: string }) {
  return (
    <section role="status" className="mb-6 rounded-2xl border-2 border-piedra-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-piedra-900">Caja cerrada</p>
        <Diferencia valor={cierre.difference} moneda={moneda} />
      </div>

      <dl className="cifras mt-3 grid grid-cols-2 gap-y-1 text-sm">
        <dt className="text-piedra-600">Contado</dt>
        <dd className="text-right font-semibold text-piedra-900">{dinero(cierre.counted_cash, moneda)}</dd>
        <dt className="text-piedra-600">Esperado</dt>
        <dd className="text-right font-semibold text-piedra-900">{dinero(cierre.expected_cash, moneda)}</dd>
      </dl>

      {Object.keys(cierre.totals).length > 0 && (
        <>
          <p className="mt-4 mb-1 text-sm font-semibold text-piedra-800">Cobrado en el turno</p>
          <ul className="cifras text-sm">
            {Object.entries(cierre.totals).map(([metodo, t]) => (
              <li key={metodo} className="flex justify-between py-0.5">
                <span className="text-piedra-600">
                  {METODOS_PAGO[metodo as MetodoPago] ?? metodo} ({t.count})
                </span>
                <span className="text-piedra-900">{dinero(t.amount, moneda)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
