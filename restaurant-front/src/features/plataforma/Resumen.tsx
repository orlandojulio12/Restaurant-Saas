import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { interpretarError } from '../../api/client'
import { AvisoError } from '../../components/ui'
import { plataforma } from './clientePlataforma'
import { Encabezado, Tarjeta } from './piezas'
import { TIPO_CUENTA, fecha, pesos } from './formato'

/** Lo primero que se mira: cuánto hay, cuánto entra y qué espera respuesta. */
export default function Resumen() {
  const { data, error } = useQuery({ queryKey: ['plataforma', 'resumen'], queryFn: plataforma.resumen })

  if (error) return <div className="p-4 lg:p-6"><AvisoError mensaje={interpretarError(error).mensaje} /></div>

  return (
    <div className="p-4 lg:p-6">
      <Encabezado titulo="Resumen" bajada="Cómo va Talva hoy." />

      {!data ? (
        <div className="h-64 animate-pulse rounded-[14px] bg-piedra-200" />
      ) : (
        <div className="flex flex-col gap-5">
          {data.pending_requests > 0 && (
            <Link
              to="/plataforma/solicitudes"
              className="flex min-h-14 items-center justify-between gap-3 rounded-[14px] border border-champana bg-white px-5 py-4 transition hover:bg-blanco-calido"
            >
              <span className="font-semibold text-tinta">
                {data.pending_requests === 1
                  ? '1 solicitud de plan espera respuesta'
                  : `${data.pending_requests} solicitudes de plan esperan respuesta`}
              </span>
              <ArrowRight className="size-5 text-verde" aria-hidden />
            </Link>
          )}

          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Cifra etiqueta="Ingreso recurrente" valor={pesos(data.recurring_month)} nota="al mes, con lo vigente" destacada />
            <Cifra etiqueta="Cobrado este mes" valor={pesos(data.income_month)} nota="pagos registrados" />
            <Cifra
              etiqueta="Restaurantes"
              valor={String(data.restaurants.total)}
              nota={`${data.restaurants.paid} de pago · ${data.restaurants.trial} en prueba · ${data.restaurants.new_30d} nuevos en 30 días`}
            />
            <Cifra
              etiqueta="Plazoletas"
              valor={String(data.food_courts.total)}
              nota={`${data.food_courts.paid} de pago${data.food_courts.suspended ? ` · ${data.food_courts.suspended} suspendidas` : ''}`}
            />
          </ul>

          <div className="grid gap-5 lg:grid-cols-2">
            <Tarjeta>
              <h2 className="mb-3 font-bold text-tinta">Cuentas por plan</h2>
              <ul className="flex flex-col gap-2.5">
                {data.by_plan.map((p) => {
                  const total = p.audience === 'food_court' ? data.food_courts.total : data.restaurants.total
                  const parte = total > 0 ? p.count / total : 0
                  return (
                    <li key={p.name}>
                      <p className="flex justify-between text-sm">
                        <span className="text-tinta">
                          {p.display_name} <span className="text-tinta-suave">· {TIPO_CUENTA[p.audience]}</span>
                        </span>
                        <span className="cifras font-semibold text-tinta">{p.count}</span>
                      </p>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-arena">
                        <div className="h-full rounded-full bg-verde" style={{ width: `${parte * 100}%` }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </Tarjeta>

            <Tarjeta>
              <h2 className="mb-3 font-bold text-tinta">Vencen en 7 días</h2>
              {data.expiring.length === 0 ? (
                <p className="text-sm text-tinta-suave">Nadie vence esta semana.</p>
              ) : (
                <ul className="divide-y divide-linea">
                  {data.expiring.map((v) => (
                    <li key={`${v.type}-${v.id}`} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                      <Link
                        to={`/plataforma/cuentas?tipo=${v.type}&id=${v.id}`}
                        className="min-w-0 truncate font-semibold text-tinta underline-offset-4 hover:underline"
                      >
                        {v.name}
                      </Link>
                      <span className="shrink-0 text-tinta-suave">
                        {v.plan_name} · {fecha(v.expires_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
          </div>
        </div>
      )}
    </div>
  )
}

function Cifra({ etiqueta, valor, nota, destacada }: { etiqueta: string; valor: string; nota: string; destacada?: boolean }) {
  return (
    <li className={`rounded-[14px] p-5 ${destacada ? 'fondo-verde text-marfil' : 'border border-linea bg-white text-tinta'}`}>
      <p className={`text-sm ${destacada ? 'text-piedra-200' : 'text-tinta-suave'}`}>{etiqueta}</p>
      <p className="cifras mt-1 text-2xl font-extrabold">{valor}</p>
      <p className={`mt-1 text-xs ${destacada ? 'text-piedra-200' : 'text-tinta-suave'}`}>{nota}</p>
    </li>
  )
}
