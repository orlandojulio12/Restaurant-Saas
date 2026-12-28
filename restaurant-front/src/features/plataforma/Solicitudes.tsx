import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { interpretarError } from '../../api/client'
import type { SolicitudDePlataforma } from '../../api/tipos'
import { AvisoError, BotonPrimario, BotonSecundario, Campo, CampoTexto, Hoja, Pestanas, Vacio, claseEntrada } from '../../components/ui'
import { plataforma } from './clientePlataforma'
import { Encabezado, Etiqueta, Paginador } from './piezas'
import { CICLO, TIPO_CUENTA, fecha, pesos } from './formato'

type Filtro = 'pending' | 'approved' | 'rejected' | 'todas'

const ESTADO: Record<string, { texto: string; tono: 'verde' | 'arena' | 'alerta' | 'champana' }> = {
  pending: { texto: 'Pendiente', tono: 'champana' },
  approved: { texto: 'Aprobada', tono: 'verde' },
  rejected: { texto: 'Rechazada', tono: 'alerta' },
  cancelled: { texto: 'Cancelada', tono: 'arena' },
}

/**
 * Lo que piden los clientes. Aprobar es decir «el pago llegó»: activa el plan
 * y deja el pago en el libro. Sin pasarela, así que nada se aprueba solo.
 */
export default function Solicitudes() {
  const [filtro, setFiltro] = useState<Filtro>('pending')
  const [pagina, setPagina] = useState(1)
  const [aprobando, setAprobando] = useState<SolicitudDePlataforma | null>(null)
  const [rechazando, setRechazando] = useState<SolicitudDePlataforma | null>(null)

  const lista = useQuery({
    queryKey: ['plataforma', 'solicitudes', filtro, pagina],
    queryFn: () => plataforma.solicitudes(filtro, pagina),
  })

  return (
    <div className="p-4 lg:p-6">
      <Encabezado titulo="Solicitudes" bajada="Planes que piden tus clientes. Aprueba cuando recibas el pago." />

      <Pestanas
        actual={filtro}
        onCambio={(f) => {
          setFiltro(f)
          setPagina(1)
        }}
        opciones={[
          { valor: 'pending', texto: 'Pendientes' },
          { valor: 'approved', texto: 'Aprobadas' },
          { valor: 'rejected', texto: 'Rechazadas' },
          { valor: 'todas', texto: 'Todas' },
        ]}
      />

      {lista.error ? (
        <AvisoError mensaje={interpretarError(lista.error).mensaje} />
      ) : !lista.data ? (
        <div className="h-48 animate-pulse rounded-[14px] bg-piedra-200" />
      ) : lista.data.data.length === 0 ? (
        <Vacio
          titulo={filtro === 'pending' ? 'Nada por responder' : 'Sin solicitudes aquí'}
          texto="Cuando un restaurante o una plazoleta pida un plan desde su panel, aparece en esta lista."
        />
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {lista.data.data.map((s) => (
              <li key={s.id} className="rounded-[14px] border border-linea bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-tinta">{s.account_name ?? 'Cuenta borrada'}</span>
                      <Etiqueta tono="arena">{TIPO_CUENTA[s.type]}</Etiqueta>
                      <Etiqueta tono={ESTADO[s.status].tono}>{ESTADO[s.status].texto}</Etiqueta>
                    </p>
                    <p className="mt-1 text-sm text-tinta">
                      Pide <strong>{s.plan_name}</strong> {CICLO[s.billing_cycle].toLowerCase()} ·{' '}
                      <span className="cifras font-semibold">{pesos(s.price)}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-tinta-suave">
                      {s.requested_by ? `${s.requested_by} · ` : ''}
                      {fecha(s.created_at)}
                    </p>
                    {s.message && (
                      <p className="mt-2 rounded-[10px] bg-marfil px-3 py-2 text-sm text-tinta">«{s.message}»</p>
                    )}
                    {s.admin_note && <p className="mt-2 text-sm text-tinta-suave">Nota: {s.admin_note}</p>}
                  </div>

                  {s.status === 'pending' && (
                    <div className="flex w-full gap-2 sm:w-auto">
                      <BotonSecundario className="flex-1 sm:flex-none" onClick={() => setRechazando(s)}>
                        Rechazar
                      </BotonSecundario>
                      <BotonPrimario className="flex-1 sm:flex-none" onClick={() => setAprobando(s)}>
                        Aprobar
                      </BotonPrimario>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Paginador pagina={pagina} ultima={lista.data.meta.last_page} onCambio={setPagina} />
        </>
      )}

      {aprobando && <Aprobar solicitud={aprobando} onCerrar={() => setAprobando(null)} />}
      {rechazando && <Rechazar solicitud={rechazando} onCerrar={() => setRechazando(null)} />}
    </div>
  )
}

function useRefrescar() {
  const clienteQuery = useQueryClient()
  // Una solicitud resuelta cambia el plan, el resumen y el libro de pagos.
  return () => clienteQuery.invalidateQueries({ queryKey: ['plataforma'] })
}

function Aprobar({ solicitud, onCerrar }: { solicitud: SolicitudDePlataforma; onCerrar: () => void }) {
  const refrescar = useRefrescar()
  const [periodos, setPeriodos] = useState('1')
  const [referencia, setReferencia] = useState('')
  const [importe, setImporte] = useState(String(solicitud.price ?? ''))
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)

  const n = Math.max(1, parseInt(periodos, 10) || 1)

  const aprobar = useMutation({
    mutationFn: () =>
      plataforma.aprobar(solicitud.id, {
        periods: n,
        reference: referencia.trim() || undefined,
        amount: importe === '' ? undefined : Number(importe),
        admin_note: nota.trim() || undefined,
      }),
    onSuccess: () => {
      refrescar()
      onCerrar()
    },
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  const unidad = solicitud.billing_cycle === 'yearly' ? 'años' : 'meses'

  return (
    <Hoja
      titulo={`Aprobar ${solicitud.plan_name}`}
      bajada={`${solicitud.account_name} · ${CICLO[solicitud.billing_cycle]}`}
      onCerrar={onCerrar}
      pie={
        <div className="flex gap-2">
          <BotonSecundario className="flex-1" onClick={onCerrar}>Cancelar</BotonSecundario>
          <BotonPrimario className="flex-1" disabled={aprobar.isPending} onClick={() => aprobar.mutate()}>
            {aprobar.isPending ? 'Activando…' : 'Activar plan'}
          </BotonPrimario>
        </div>
      }
    >
      <CampoTexto
        etiqueta={`Periodos pagados (${unidad})`}
        tipo="number"
        min={1}
        max={36}
        valor={periodos}
        onCambio={(v) => {
          setPeriodos(v)
          const k = Math.max(1, parseInt(v, 10) || 1)
          if (solicitud.price !== null) setImporte(String(solicitud.price * k))
        }}
      />
      <CampoTexto
        etiqueta="Importe recibido"
        ayuda="(COP)"
        tipo="number"
        min={0}
        valor={importe}
        onCambio={setImporte}
        inputMode="numeric"
      />
      <CampoTexto
        etiqueta="Referencia del pago"
        ayuda="(opcional)"
        valor={referencia}
        onCambio={setReferencia}
        placeholder="NEQUI-4471, número de transferencia…"
      />
      <Campo etiqueta="Nota para el cliente" ayuda="(opcional)">
        <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={500} className={`${claseEntrada} py-3`} />
      </Campo>
      <p className="text-sm text-tinta-suave">
        Si ya tiene ese plan vigente, el nuevo periodo empieza cuando termina el actual.
      </p>
      {error && <div className="mt-3"><AvisoError mensaje={error} /></div>}
    </Hoja>
  )
}

function Rechazar({ solicitud, onCerrar }: { solicitud: SolicitudDePlataforma; onCerrar: () => void }) {
  const refrescar = useRefrescar()
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)

  const rechazar = useMutation({
    mutationFn: () => plataforma.rechazar(solicitud.id, nota.trim()),
    onSuccess: () => {
      refrescar()
      onCerrar()
    },
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  return (
    <Hoja
      titulo="Rechazar solicitud"
      bajada={`${solicitud.account_name} · ${solicitud.plan_name}`}
      onCerrar={onCerrar}
      pie={
        <div className="flex gap-2">
          <BotonSecundario className="flex-1" onClick={onCerrar}>Volver</BotonSecundario>
          <button
            disabled={rechazar.isPending}
            onClick={() => rechazar.mutate()}
            className="min-h-12 flex-1 rounded-[10px] bg-cancelado px-4 font-display font-bold text-white transition disabled:opacity-40"
          >
            Rechazar
          </button>
        </div>
      }
    >
      <Campo etiqueta="Motivo" ayuda="(lo ve el cliente)">
        <textarea
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="No recibimos el pago, escríbenos…"
          className={`${claseEntrada} py-3`}
        />
      </Campo>
      {error && <AvisoError mensaje={error} />}
    </Hoja>
  )
}
