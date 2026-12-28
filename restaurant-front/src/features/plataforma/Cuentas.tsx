import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { interpretarError } from '../../api/client'
import type { AudienciaPlan, CicloCobro, DetallePlazoleta, DetalleRestaurante } from '../../api/tipos'
import { LogoDelLocal } from '../../components/marca/LogoDelLocal'
import { AvisoError, BotonPrimario, BotonSecundario, Campo, CampoTexto, Hoja, Pestanas, Vacio, claseEntrada } from '../../components/ui'
import { plataforma, type FiltrosCuentas } from './clientePlataforma'
import { Encabezado, Etiqueta, Paginador } from './piezas'
import { CICLO, fecha, pesos } from './formato'

const CUPOS: Record<string, string> = {
  tables: 'Mesas',
  products: 'Productos',
  daily_orders: 'Pedidos hoy',
  locals: 'Locales',
  shared_tables: 'Mesas compartidas',
}

/**
 * Restaurantes y plazoletas. Se ve su plan, su uso y quién la administra, y se
 * puede cambiar el plan a mano o suspenderla. Las ventas de nadie: el volumen de
 * pedidos dice si usan el producto, no cómo va su negocio.
 */
export default function Cuentas() {
  const [params, setParams] = useSearchParams()
  const tipo: AudienciaPlan = params.get('tipo') === 'food_court' ? 'food_court' : 'restaurant'
  const abierta = params.get('id') ? Number(params.get('id')) : null

  const [texto, setTexto] = useState('')
  const [filtros, setFiltros] = useState<FiltrosCuentas>({ estado: '', page: 1 })

  // Buscar mientras se escribe, sin una petición por tecla.
  useEffect(() => {
    const t = setTimeout(() => setFiltros((f) => ({ ...f, buscar: texto.trim(), page: 1 })), 300)
    return () => clearTimeout(t)
  }, [texto])

  const restaurantes = useQuery({
    queryKey: ['plataforma', 'restaurantes', filtros],
    queryFn: () => plataforma.restaurantes(filtros),
    enabled: tipo === 'restaurant',
  })
  const plazoletas = useQuery({
    queryKey: ['plataforma', 'plazoletas', filtros],
    queryFn: () => plataforma.plazoletas(filtros),
    enabled: tipo === 'food_court',
  })
  const consulta = tipo === 'restaurant' ? restaurantes : plazoletas

  const cambiarParams = (cambios: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    Object.entries(cambios).forEach(([k, v]) => (v === null ? p.delete(k) : p.set(k, v)))
    setParams(p, { replace: true })
  }

  return (
    <div className="p-4 lg:p-6">
      <Encabezado titulo="Cuentas" bajada="Quién usa Talva y en qué plan está." />

      <Pestanas
        actual={tipo}
        onCambio={(t) => {
          cambiarParams({ tipo: t, id: null })
          setFiltros((f) => ({ ...f, page: 1 }))
        }}
        opciones={[
          { valor: 'restaurant', texto: 'Restaurantes', contador: restaurantes.data?.meta.total },
          { valor: 'food_court', texto: 'Plazoletas', contador: plazoletas.data?.meta.total },
        ]}
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Buscar</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-tinta-suave" aria-hidden />
          <input
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Nombre, slug o ciudad"
            className={`${claseEntrada} bg-white pl-10`}
          />
        </label>
        <label>
          <span className="sr-only">Estado</span>
          <select
            value={filtros.estado}
            onChange={(e) => setFiltros((f) => ({ ...f, estado: e.target.value as FiltrosCuentas['estado'], page: 1 }))}
            className={`${claseEntrada} bg-white sm:w-48`}
          >
            <option value="">Todas</option>
            <option value="activos">Activas</option>
            <option value="suspendidos">Suspendidas</option>
          </select>
        </label>
      </div>

      {consulta.error ? (
        <AvisoError mensaje={interpretarError(consulta.error).mensaje} />
      ) : !consulta.data ? (
        <div className="h-64 animate-pulse rounded-[14px] bg-piedra-200" />
      ) : consulta.data.data.length === 0 ? (
        <Vacio titulo="Sin resultados" texto="Prueba con otro nombre o quita el filtro de estado." />
      ) : (
        <>
          <ul className="overflow-hidden rounded-[14px] border border-linea bg-white">
            {consulta.data.data.map((c) => (
              <li key={c.id} className="border-b border-linea last:border-b-0">
                <button
                  onClick={() => cambiarParams({ id: String(c.id) })}
                  className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-blanco-calido"
                >
                  <LogoDelLocal nombre={c.name} logo={c.logo_url} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-semibold text-tinta">{c.name}</span>
                      {!c.is_active && <Etiqueta tono="alerta">Suspendida</Etiqueta>}
                      {c.pending_request && <Etiqueta tono="champana">Pidió plan</Etiqueta>}
                    </span>
                    <span className="block truncate text-xs text-tinta-suave">
                      {[
                        c.city,
                        'staff' in c ? `${c.orders_30d} pedidos en 30 días` : `${c.locals} locales · ${c.tables} mesas`,
                        'food_court' in c && c.food_court ? `en ${c.food_court}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold text-tinta">{c.plan_name}</span>
                    <span className="block text-xs text-tinta-suave">
                      {c.expires_at
                        ? `${'is_trial' in c && c.is_trial ? 'prueba ' : ''}hasta ${fecha(c.expires_at)}`
                        : 'sin pago'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Paginador
            pagina={consulta.data.meta.current_page}
            ultima={consulta.data.meta.last_page}
            onCambio={(page) => setFiltros((f) => ({ ...f, page }))}
          />
        </>
      )}

      {abierta !== null && <Detalle tipo={tipo} id={abierta} onCerrar={() => cambiarParams({ id: null })} />}
    </div>
  )
}

function Detalle({ tipo, id, onCerrar }: { tipo: AudienciaPlan; id: number; onCerrar: () => void }) {
  const clienteQuery = useQueryClient()
  const clave = ['plataforma', tipo, id]
  const detalle = useQuery<DetalleRestaurante | DetallePlazoleta>({
    queryKey: clave,
    queryFn: () => (tipo === 'restaurant' ? plataforma.restaurante(id) : plataforma.plazoleta(id)),
  })
  const planes = useQuery({ queryKey: ['plataforma', 'planes'], queryFn: plataforma.planes })

  const [error, setError] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [cambiando, setCambiando] = useState(false)

  const alResolver = (d: DetalleRestaurante | DetallePlazoleta) => {
    clienteQuery.setQueryData(clave, d)
    clienteQuery.invalidateQueries({ queryKey: ['plataforma'], refetchType: 'active' })
    setConfirmando(false)
    setCambiando(false)
  }

  const estado = useMutation({
    mutationFn: (activo: boolean) =>
      tipo === 'restaurant' ? plataforma.estadoRestaurante(id, activo) : plataforma.estadoPlazoleta(id, activo),
    onSuccess: alResolver,
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  const d = detalle.data

  return (
    <Hoja titulo={d?.name ?? 'Cargando…'} bajada={d ? `/${d.slug}${d.city ? ` · ${d.city}` : ''}` : undefined} onCerrar={onCerrar}
      pie={<BotonSecundario className="w-full" onClick={onCerrar}>Cerrar</BotonSecundario>}
    >
      {detalle.error && <AvisoError mensaje={interpretarError(detalle.error).mensaje} />}
      {!d ? (
        <div className="h-48 animate-pulse rounded-[14px] bg-piedra-200" />
      ) : (
        <div className="flex flex-col gap-5">
          {error && <AvisoError mensaje={error} />}

          <section className="rounded-[10px] bg-marfil p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-tinta-suave">Plan</p>
                <p className="text-lg font-bold text-tinta">{d.plan_name}</p>
                <p className="text-sm text-tinta-suave">{d.expires_at
                    ? `${'is_trial' in d && d.is_trial ? 'Prueba gratis' : 'Pagado'} hasta ${fecha(d.expires_at)}`
                    : 'Sin pago vigente'}</p>
              </div>
              {!cambiando && <BotonSecundario onClick={() => setCambiando(true)}>Cambiar</BotonSecundario>}
            </div>
            {cambiando && planes.data && (
              <CambiarPlan
                tipo={tipo}
                actual={d.plan}
                planes={planes.data.filter((p) => p.audience === tipo)}
                onCancelar={() => setCambiando(false)}
                onGuardar={(datos) =>
                  (tipo === 'restaurant' ? plataforma.planRestaurante(id, datos) : plataforma.planPlazoleta(id, datos)).then(alResolver)
                }
              />
            )}
            <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Object.entries(d.usage).map(([k, u]) => (
                <li key={k} className="rounded-lg bg-white px-3 py-2 text-sm">
                  <span className="block text-xs text-tinta-suave">{CUPOS[k] ?? k}</span>
                  <span className="cifras font-semibold text-tinta">
                    {u.used}
                    {u.limit > 0 ? ` / ${u.limit}` : ' · sin límite'}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="mb-1.5 text-sm font-bold text-tinta">Administradores</h3>
            <ul className="text-sm">
              {d.admins.map((a) => (
                <li key={a.email} className="flex flex-wrap justify-between gap-x-3 py-1">
                  <span className="text-tinta">
                    {a.name} · <a className="text-verde underline underline-offset-4" href={`mailto:${a.email}`}>{a.email}</a>
                  </span>
                  <span className="text-xs text-tinta-suave">
                    {a.last_login_at ? `entró ${fecha(a.last_login_at)}` : 'nunca entró'}
                  </span>
                </li>
              ))}
            </ul>
            {'phone' in d && d.phone && <p className="mt-1 text-sm text-tinta-suave">Teléfono: {d.phone}</p>}
            {'restaurants' in d && d.restaurants.length > 0 && (
              <p className="mt-2 text-sm text-tinta-suave">
                Locales: {d.restaurants.map((r) => r.name).join(', ')}
              </p>
            )}
          </section>

          {d.history.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-sm font-bold text-tinta">Pagos</h3>
              <ul className="divide-y divide-linea text-sm">
                {d.history.map((h) => (
                  <li key={h.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="text-tinta">
                      {h.plan_name} · {CICLO[h.cycle]}{' '}
                      <span className="text-tinta-suave">{fecha(h.from)} – {fecha(h.to)}</span>
                    </span>
                    <span className="cifras text-tinta">
                      {pesos(h.amount)}
                      {h.reference && <span className="ml-2 text-xs text-tinta-suave">{h.reference}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-[10px] border border-linea p-4">
            <h3 className="text-sm font-bold text-tinta">{d.is_active ? 'Suspender la cuenta' : 'Cuenta suspendida'}</h3>
            <p className="mt-1 text-sm text-tinta-suave">
              {d.is_active
                ? tipo === 'restaurant'
                  ? 'Nadie del personal podrá entrar al panel hasta que la reactives. La carta del QR sigue visible.'
                  : 'El administrador del lote no podrá entrar. Los locales siguen funcionando.'
                : 'Nadie puede entrar al panel. Reactívala cuando se resuelva.'}
            </p>
            <div className="mt-3 flex gap-2">
              {d.is_active && !confirmando && (
                <BotonSecundario onClick={() => setConfirmando(true)}>Suspender</BotonSecundario>
              )}
              {d.is_active && confirmando && (
                <>
                  <BotonSecundario onClick={() => setConfirmando(false)}>Cancelar</BotonSecundario>
                  <button
                    disabled={estado.isPending}
                    onClick={() => estado.mutate(false)}
                    className="min-h-12 rounded-[10px] bg-cancelado px-4 font-display font-bold text-white disabled:opacity-40"
                  >
                    Sí, suspender
                  </button>
                </>
              )}
              {!d.is_active && (
                <BotonPrimario disabled={estado.isPending} onClick={() => estado.mutate(true)}>
                  Reactivar
                </BotonPrimario>
              )}
            </div>
          </section>
        </div>
      )}
    </Hoja>
  )
}

function CambiarPlan({
  tipo,
  actual,
  planes,
  onCancelar,
  onGuardar,
}: {
  tipo: AudienciaPlan
  actual: string | null
  planes: { name: string; display_name: string; price_monthly: number; price_yearly: number }[]
  onCancelar: () => void
  onGuardar: (d: { plan: string; billing_cycle: CicloCobro; periods: number; amount?: number; reference?: string }) => Promise<unknown>
}) {
  const [plan, setPlan] = useState(actual ?? planes[0]?.name ?? '')
  const [ciclo, setCiclo] = useState<CicloCobro>('monthly')
  const [periodos, setPeriodos] = useState('1')
  const [importe, setImporte] = useState('')
  const [referencia, setReferencia] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  const elegido = planes.find((p) => p.name === plan)
  const gratis = (elegido?.price_monthly ?? 0) === 0
  const n = Math.max(1, parseInt(periodos, 10) || 1)
  const sugerido = elegido ? (ciclo === 'yearly' ? elegido.price_yearly : elegido.price_monthly) * n : 0

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      await onGuardar({
        plan,
        billing_cycle: ciclo,
        periods: n,
        amount: importe === '' ? undefined : Number(importe),
        reference: referencia.trim() || undefined,
      })
    } catch (e) {
      const f = interpretarError(e)
      setError(f.campos?.plan?.[0] ?? f.mensaje)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="mt-4 border-t border-linea pt-4">
      <Campo etiqueta="Plan">
        <select value={plan} onChange={(e) => setPlan(e.target.value)} className={`${claseEntrada} bg-white`}>
          {planes.map((p) => (
            <option key={p.name} value={p.name}>
              {p.display_name}
            </option>
          ))}
        </select>
      </Campo>

      {gratis ? (
        <p className="mb-4 text-sm text-tinta-suave">
          Pasar {tipo === 'restaurant' ? 'el restaurante' : 'la plazoleta'} al gratuito da de baja el periodo pagado.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Ciclo">
              <select value={ciclo} onChange={(e) => setCiclo(e.target.value as CicloCobro)} className={`${claseEntrada} bg-white`}>
                <option value="monthly">Mensual</option>
                <option value="yearly">Anual</option>
              </select>
            </Campo>
            <CampoTexto etiqueta="Periodos" tipo="number" min={1} max={36} valor={periodos} onCambio={setPeriodos} />
          </div>
          <CampoTexto
            etiqueta="Importe recibido"
            ayuda={`(vacío = ${pesos(sugerido)})`}
            tipo="number"
            min={0}
            valor={importe}
            onCambio={setImporte}
          />
          <CampoTexto etiqueta="Referencia" ayuda="(opcional)" valor={referencia} onCambio={setReferencia} />
        </>
      )}

      {error && <div className="mb-3"><AvisoError mensaje={error} /></div>}

      <div className="flex gap-2">
        <BotonSecundario className="flex-1" onClick={onCancelar}>Cancelar</BotonSecundario>
        <BotonPrimario className="flex-1" disabled={guardando || !plan} onClick={guardar}>
          {guardando ? 'Guardando…' : 'Aplicar'}
        </BotonPrimario>
      </div>
    </div>
  )
}
