import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { interpretarError } from '../../api/client'
import { AvisoError, Vacio } from '../../components/ui'
import { plataforma } from './clientePlataforma'
import { Encabezado, Paginador } from './piezas'
import { CICLO, TIPO_CUENTA, fecha, pesos } from './formato'

const ESTADO: Record<string, string> = {
  active: 'Vigente',
  trialing: 'Prueba',
  cancelled: 'Dado de baja',
  expired: 'Vencido',
  past_due: 'Atrasado',
}

/** Cada activación es un pago recibido: este es el libro de ingresos. */
export default function Pagos() {
  const [pagina, setPagina] = useState(1)
  const pagos = useQuery({ queryKey: ['plataforma', 'pagos', pagina], queryFn: () => plataforma.pagos(pagina) })

  return (
    <div className="p-4 lg:p-6">
      <Encabezado titulo="Pagos" bajada="Lo registrado al aprobar solicitudes o cambiar un plan a mano." />

      {pagos.error ? (
        <AvisoError mensaje={interpretarError(pagos.error).mensaje} />
      ) : !pagos.data ? (
        <div className="h-64 animate-pulse rounded-[14px] bg-piedra-200" />
      ) : pagos.data.data.length === 0 ? (
        <Vacio titulo="Aún no hay pagos" texto="Aparecen aquí cuando apruebas una solicitud o activas un plan a mano." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-[14px] border border-linea bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-linea text-xs text-tinta-suave">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Registrado</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Cuenta</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Plan</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Periodo</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linea">
                {pagos.data.data.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 text-tinta-suave">{fecha(p.created_at)}</td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/plataforma/cuentas?tipo=${p.type}&id=${p.account_id}`}
                        className="font-semibold text-tinta underline-offset-4 hover:underline"
                      >
                        {p.account_name ?? '—'}
                      </Link>
                      <span className="block text-xs text-tinta-suave">{TIPO_CUENTA[p.type]}</span>
                    </td>
                    <td className="px-4 py-3 text-tinta">
                      {p.plan_name} · {CICLO[p.cycle]}
                      <span className="block text-xs text-tinta-suave">{ESTADO[p.status] ?? p.status}</span>
                    </td>
                    <td className="px-4 py-3 text-tinta-suave">
                      {fecha(p.from)} – {fecha(p.to)}
                    </td>
                    <td className="cifras px-4 py-3 text-right text-tinta">
                      <span className="font-semibold">{pesos(p.amount)}</span>
                      {p.reference && <span className="block text-xs text-tinta-suave">{p.reference}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Paginador pagina={pagina} ultima={pagos.data.meta.last_page} onCambio={setPagina} />
        </>
      )}
    </div>
  )
}
