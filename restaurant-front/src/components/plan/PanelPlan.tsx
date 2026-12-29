import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Check, Clock, Sparkles } from 'lucide-react'
import { interpretarError } from '../../api/client'
import type { CicloCobro, EstadoDePlan, PlanPublico, SolicitudPlan } from '../../api/tipos'
import { dinero } from '../../lib/formato'
import { NOMBRE_CARTA_FOTO } from '../../lib/cartaFoto'
import { AvisoError, BotonPrimario, BotonSecundario, Campo, Hoja, claseEntrada } from '../ui'

/**
 * El plan del cliente y cómo subir de plan, igual para un restaurante y para
 * una plazoleta: cambian la ruta y los cupos que se miden, no la pantalla.
 *
 * No hay pasarela. Solicitar no cobra ni cambia nada: avisa a la plataforma,
 * el pago se coordina por fuera y el plan se activa cuando se aprueba.
 */
export type ApiDePlan = {
  leer: () => Promise<EstadoDePlan>
  solicitar: (d: { plan: string; billing_cycle: CicloCobro; message?: string }) => Promise<SolicitudPlan>
  cancelar: (id: number) => Promise<unknown>
}

/** Qué se mide en cada tipo de cuenta, en el orden en que se muestra. */
const CUPOS: Record<string, string> = {
  tables: 'Mesas',
  products: 'Productos',
  daily_orders: 'Pedidos hoy',
  locals: 'Locales',
  shared_tables: 'Mesas compartidas',
}

export default function PanelPlan({
  api,
  claveQuery,
  moneda = 'COP',
}: {
  api: ApiDePlan
  claveQuery: readonly unknown[]
  moneda?: string
}) {
  const consulta = useQuery({ queryKey: claveQuery, queryFn: api.leer })

  if (consulta.error) return <AvisoError mensaje={interpretarError(consulta.error).mensaje} />
  if (!consulta.data) return <div className="h-72 animate-pulse rounded-[14px] bg-piedra-200" />

  return <Contenido datos={consulta.data} api={api} claveQuery={claveQuery} moneda={moneda} />
}

function Contenido({
  datos,
  api,
  claveQuery,
  moneda,
}: {
  datos: EstadoDePlan
  api: ApiDePlan
  claveQuery: readonly unknown[]
  moneda: string
}) {
  const clienteQuery = useQueryClient()
  const [ciclo, setCiclo] = useState<CicloCobro>('monthly')
  const [eligiendo, setEligiendo] = useState<PlanPublico | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refrescar = () => clienteQuery.invalidateQueries({ queryKey: claveQuery })

  const cancelar = useMutation({
    mutationFn: api.cancelar,
    onSuccess: refrescar,
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  const actual = datos.plan
  const pendiente = datos.requests.find((r) => r.status === 'pending')
  // Solo la última resuelta importa: una nota de rechazo de hace un año ya no dice nada.
  const ultima = datos.requests.find((r) => r.status !== 'pending')
  const precioActual = actual?.price_monthly ?? 0
  const enPrueba = Boolean(datos.subscription?.is_trial)
  // La prueba gratis no es un pago: no va en la lista de lo pagado.
  const pagos = datos.history.filter((h) => !h.is_trial)

  return (
    <div className="flex flex-col gap-5">
      {error && <AvisoError mensaje={error} />}

      {/* ── Dónde está ─────────────────────────────────────────────── */}
      <section className="rounded-[14px] border border-linea bg-blanco-calido p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase text-tinta-suave" style={{ letterSpacing: '0.12em' }}>
              Tu plan
            </p>
            <h2 className="mt-1 text-2xl font-extrabold text-tinta">{actual?.display_name ?? 'Gratis'}</h2>
            <p className="mt-1 text-sm text-tinta-suave">
              {datos.subscription?.is_trial ? (
                <>
                  Prueba gratis hasta el <strong className="text-tinta">{fecha(datos.subscription.expires_at)}</strong>
                  {' · '}
                  {datos.subscription.days_left === 1 ? 'queda 1 día' : `quedan ${datos.subscription.days_left} días`}
                </>
              ) : datos.subscription ? (
                <>
                  Pagado hasta el <strong className="text-tinta">{fecha(datos.subscription.expires_at)}</strong>
                  {' · '}
                  {datos.subscription.days_left === 1 ? 'queda 1 día' : `quedan ${datos.subscription.days_left} días`}
                </>
              ) : precioActual > 0 ? (
                'Sin pago vigente'
              ) : (
                'Sin costo. Sube cuando lo necesites.'
              )}
            </p>
          </div>
          {precioActual > 0 && !datos.subscription?.is_trial && (
            <p className="cifras text-right text-tinta">
              <span className="text-xl font-extrabold">{dinero(precioActual, moneda)}</span>
              <span className="block text-xs text-tinta-suave">al mes</span>
            </p>
          )}
        </div>

        <ul className="mt-5 grid gap-3 sm:grid-cols-3">
          {Object.entries(datos.usage).map(([clave, uso]) => (
            <Medidor key={clave} etiqueta={CUPOS[clave] ?? clave} usado={uso.used} limite={uso.limit} />
          ))}
        </ul>
      </section>

      {/* ── La prueba gratis ───────────────────────────────────────── */}
      {datos.subscription?.is_trial && !pendiente && (
        <section
          role="status"
          className="rounded-[14px] border border-champana bg-white p-4 text-sm text-tinta-suave"
        >
          <p className="font-semibold text-tinta">Estás probando {actual?.display_name ?? 'Pro'} gratis</p>
          <p className="mt-1">
            Al terminar la prueba vuelves al plan Gratis: no se cobra nada ni se borra nada, solo se
            apagan las funciones de pago. Para seguir con ellas, pide un plan abajo antes del{' '}
            {fecha(datos.subscription.expires_at)}.
          </p>
        </section>
      )}

      {/* ── Lo que está en curso ───────────────────────────────────── */}
      {pendiente && (
        <section
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-champana bg-white p-4"
        >
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 size-5 shrink-0 text-champana-texto" aria-hidden />
            <div>
              <p className="font-semibold text-tinta">
                Pediste {pendiente.plan_name} {pendiente.billing_cycle === 'yearly' ? 'anual' : 'mensual'}
              </p>
              <p className="text-sm text-tinta-suave">
                Te contactamos para coordinar el pago. El plan se activa en cuanto lo confirmemos.
              </p>
            </div>
          </div>
          <BotonSecundario disabled={cancelar.isPending} onClick={() => cancelar.mutate(pendiente.id)}>
            Cancelar solicitud
          </BotonSecundario>
        </section>
      )}

      {!pendiente && ultima?.status === 'rejected' && (
        <p className="rounded-[14px] border border-linea bg-white p-4 text-sm text-tinta-suave">
          Tu solicitud de {ultima.plan_name} no se aprobó
          {ultima.admin_note ? <>: «{ultima.admin_note}»</> : '.'} Puedes volver a pedirla.
        </p>
      )}

      {/* ── A dónde puede ir ───────────────────────────────────────── */}
      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-tinta">Planes</h2>
            <p className="text-sm text-tinta-suave">Elige uno mayor y te ayudamos a activarlo.</p>
          </div>
          <div role="radiogroup" aria-label="Forma de pago" className="flex rounded-[10px] bg-arena p-1">
            {(['monthly', 'yearly'] as const).map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={ciclo === c}
                onClick={() => setCiclo(c)}
                className={`relative min-h-11 rounded-lg px-4 text-sm font-semibold transition ${
                  ciclo === c ? 'text-marfil' : 'text-tinta-suave hover:text-tinta'
                }`}
              >
                {ciclo === c && (
                  <motion.span
                    layoutId="ciclo-plan"
                    className="absolute inset-0 rounded-lg bg-verde"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative">{c === 'monthly' ? 'Mensual' : 'Anual'}</span>
              </button>
            ))}
          </div>
        </div>

        <ul className="grid gap-3 md:grid-cols-3">
          {datos.available.map((p) => {
            const esActual = p.id === actual?.id
            // En la prueba gratis se compara con el plan al que caería, el
            // gratuito: igual que el backend, que deja pedir cualquiera de pago.
            const base = enPrueba ? 0 : precioActual
            const esMayor = p.price_monthly > base
            const renovable = esActual && precioActual > 0 && !enPrueba
            const precio = ciclo === 'yearly' ? p.price_yearly : p.price_monthly
            const ahorro = p.price_monthly * 12 - p.price_yearly

            return (
              <li
                key={p.id}
                className={`flex flex-col rounded-[14px] border bg-white p-5 ${
                  esActual ? 'border-verde ring-1 ring-verde' : 'border-linea'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-tinta">{p.display_name}</h3>
                  {esActual && (
                    <span className="rounded-full bg-verde px-2.5 py-0.5 text-xs font-semibold text-marfil">
                      {enPrueba ? 'Lo estás probando' : 'Tu plan'}
                    </span>
                  )}
                </div>

                <p className="cifras mt-3 text-tinta">
                  <span className="text-2xl font-extrabold">{precio > 0 ? dinero(precio, moneda) : 'Gratis'}</span>
                  {precio > 0 && (
                    <span className="text-sm text-tinta-suave"> / {ciclo === 'yearly' ? 'año' : 'mes'}</span>
                  )}
                </p>
                {ciclo === 'yearly' && ahorro > 0 && (
                  <p className="text-xs font-semibold text-champana-texto">Ahorras {dinero(ahorro, moneda)}</p>
                )}

                <ul className="mt-4 flex flex-1 flex-col gap-2 text-sm text-tinta">
                  {incluye(p).map((linea) => (
                    <li key={linea} className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-salvia" aria-hidden />
                      {linea}
                    </li>
                  ))}
                </ul>

                <div className="mt-5">
                  {esMayor || renovable ? (
                    <BotonPrimario
                      className="w-full"
                      disabled={Boolean(pendiente)}
                      onClick={() => {
                        setError(null)
                        setEligiendo(p)
                      }}
                    >
                      {renovable ? 'Renovar' : 'Solicitar'}
                    </BotonPrimario>
                  ) : (
                    <p className="flex min-h-12 items-center justify-center text-sm text-tinta-suave">
                      {esActual ? 'Es el que tienes' : enPrueba ? 'Al terminar la prueba' : 'Incluido en el tuyo'}
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        {pendiente && (
          <p className="mt-2 text-sm text-tinta-suave">Cancela la solicitud en curso si quieres pedir otro.</p>
        )}
      </section>

      {/* ── Lo que ya pagó ─────────────────────────────────────────── */}
      {pagos.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-bold text-tinta">Pagos registrados</h2>
          <ul className="divide-y divide-linea rounded-[14px] border border-linea bg-white">
            {pagos.map((h, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="text-tinta">
                  <strong className="font-semibold">{nombrePlan(h.plan, datos.available)}</strong>{' '}
                  <span className="text-tinta-suave">
                    {fecha(h.from)} – {fecha(h.to)}
                  </span>
                </span>
                <span className="cifras text-tinta">
                  {h.amount !== null ? dinero(h.amount, moneda) : '—'}
                  {h.status !== 'active' && <span className="ml-2 text-tinta-suave">({ESTADO_PAGO[h.status] ?? h.status})</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {eligiendo && (
        <Solicitar
          plan={eligiendo}
          cicloInicial={ciclo}
          moneda={moneda}
          api={api}
          onCerrar={() => setEligiendo(null)}
          onEnviada={() => {
            setEligiendo(null)
            refrescar()
          }}
        />
      )}
    </div>
  )
}

function Solicitar({
  plan,
  cicloInicial,
  moneda,
  api,
  onCerrar,
  onEnviada,
}: {
  plan: PlanPublico
  cicloInicial: CicloCobro
  moneda: string
  api: ApiDePlan
  onCerrar: () => void
  onEnviada: () => void
}) {
  const [ciclo, setCiclo] = useState(cicloInicial)
  const [mensaje, setMensaje] = useState('')
  const [error, setError] = useState<string | null>(null)

  const enviar = useMutation({
    mutationFn: () => api.solicitar({ plan: plan.name, billing_cycle: ciclo, message: mensaje.trim() || undefined }),
    onSuccess: onEnviada,
    onError: (e) => {
      const f = interpretarError(e)
      setError(f.campos?.plan?.[0] ?? f.mensaje)
    },
  })

  const total = ciclo === 'yearly' ? plan.price_yearly : plan.price_monthly

  return (
    <Hoja
      titulo={`Solicitar ${plan.display_name}`}
      bajada="No se cobra nada ahora."
      onCerrar={onCerrar}
      pie={
        <div className="flex gap-2">
          <BotonSecundario className="flex-1" onClick={onCerrar}>
            Cancelar
          </BotonSecundario>
          <BotonPrimario className="flex-1" disabled={enviar.isPending} onClick={() => enviar.mutate()}>
            {enviar.isPending ? 'Enviando…' : 'Enviar solicitud'}
          </BotonPrimario>
        </div>
      }
    >
      <fieldset className="mb-4">
        <legend className="mb-1.5 text-sm font-semibold text-piedra-800">Forma de pago</legend>
        <div className="grid grid-cols-2 gap-2">
          {(['monthly', 'yearly'] as const).map((c) => (
            <label
              key={c}
              className={`flex min-h-14 cursor-pointer flex-col justify-center rounded-[10px] border px-3 py-2 ${
                ciclo === c ? 'border-verde bg-marca-50' : 'border-linea'
              }`}
            >
              <input
                type="radio"
                name="ciclo"
                className="sr-only"
                checked={ciclo === c}
                onChange={() => setCiclo(c)}
              />
              <span className="text-sm font-semibold text-tinta">{c === 'monthly' ? 'Mensual' : 'Anual'}</span>
              <span className="cifras text-sm text-tinta-suave">
                {dinero(c === 'yearly' ? plan.price_yearly : plan.price_monthly, moneda)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <Campo etiqueta="Mensaje" ayuda="(opcional)">
        <textarea
          value={mensaje}
          onChange={(e) => setMensaje(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Cómo prefieres pagar, a qué número escribirte…"
          className={`${claseEntrada} py-3`}
        />
      </Campo>

      <div className="rounded-[10px] bg-marfil p-4 text-sm text-tinta">
        <p className="flex justify-between font-semibold">
          <span>Total a pagar</span>
          <span className="cifras">{dinero(total, moneda)}</span>
        </p>
        <p className="mt-2 text-tinta-suave">
          Te contactamos para coordinar el pago por transferencia o Nequi. El plan se activa en cuanto lo
          confirmemos; si renuevas antes de vencer, no pierdes los días que te quedan.
        </p>
      </div>

      {error && (
        <div className="mt-4">
          <AvisoError mensaje={error} />
        </div>
      )}
    </Hoja>
  )
}

function Medidor({ etiqueta, usado, limite }: { etiqueta: string; usado: number; limite: number }) {
  const sinTope = limite <= 0
  const lleno = !sinTope && usado >= limite
  const proporcion = sinTope ? 0 : Math.min(1, usado / limite)

  return (
    <li className="rounded-[10px] bg-marfil p-3">
      <p className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-tinta-suave">{etiqueta}</span>
        <span className={`cifras font-semibold ${lleno ? 'text-pendiente' : 'text-tinta'}`}>
          {usado}
          {sinTope ? '' : ` de ${limite}`}
        </span>
      </p>
      {sinTope ? (
        <p className="mt-2 flex items-center gap-1 text-xs text-tinta-suave">
          <Sparkles className="size-3.5" aria-hidden /> Sin límite
        </p>
      ) : (
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-arena"
          role="meter"
          aria-label={etiqueta}
          aria-valuemin={0}
          aria-valuemax={limite}
          aria-valuenow={usado}
        >
          <motion.div
            className={`h-full origin-left rounded-full ${lleno ? 'bg-pendiente' : 'bg-verde'}`}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: proporcion }}
            transition={{ type: 'spring', stiffness: 120, damping: 22 }}
          />
        </div>
      )}
      {lleno && <p className="mt-1.5 text-xs font-semibold text-pendiente">Llegaste al límite</p>}
    </li>
  )
}

/** Lo que trae cada plan, con las palabras con que se ve en el panel. */
function incluye(p: PlanPublico): string[] {
  const cupo = (n: number, uno: string, varios: string) =>
    n <= 0 ? `${varios.charAt(0).toUpperCase()}${varios.slice(1)} sin límite` : `${n} ${n === 1 ? uno : varios}`

  if (p.audience === 'food_court') {
    return [cupo(p.max_locals, 'local', 'locales'), cupo(p.max_shared_tables, 'mesa compartida', 'mesas compartidas'), 'QR por mesa y código del lote']
  }

  // El bot de WhatsApp no se anuncia: nunca ha hablado con Meta.
  return [
    cupo(p.max_tables, 'mesa', 'mesas'),
    cupo(p.max_products, 'producto', 'productos'),
    p.max_daily_orders <= 0 ? 'Pedidos sin límite' : `${p.max_daily_orders} pedidos al día`,
    ...(p.has_inventory ? ['Inventario por ingredientes'] : []),
    ...(p.has_reports ? ['Reportes de ventas'] : []),
    ...(p.has_financials ? ['Módulo financiero'] : []),
    ...(p.has_menu_import ? [NOMBRE_CARTA_FOTO] : []),
  ]
}

const ESTADO_PAGO: Record<string, string> = {
  cancelled: 'dado de baja',
  expired: 'vencido',
  trialing: 'prueba',
}

function nombrePlan(nombre: string | null, planes: PlanPublico[]): string {
  return planes.find((p) => p.name === nombre)?.display_name ?? nombre ?? 'Plan'
}

/** Fecha de calendario ('2027-01-31'): se fija a mediodía para que ninguna zona la corra un día. */
function fecha(dia: string): string {
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${dia}T12:00:00Z`))
}
