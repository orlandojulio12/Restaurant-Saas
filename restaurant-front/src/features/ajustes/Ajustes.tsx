import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { gestionAjustes, gestionPlan } from '../../api/gestion'
import { Pestanas } from '../../components/ui'
import { useSesion } from '../auth/SesionContext'
import PanelLocal from './PanelLocal'
import PanelMesas from './PanelMesas'
import PanelUsuarios from './PanelUsuarios'
import PanelPlan from '../../components/plan/PanelPlan'

/**
 * Ajustes del restaurante.
 *
 * Es la pantalla que desbloquea a un local nuevo: sin mesas no se puede tomar
 * un solo pedido. Por eso, cuando aún no hay ninguna, la sección de mesas se
 * abre primero aunque no sea la primera pestaña.
 *
 * Un local de plazoleta no tiene mesas propias: ni pestaña ni ese empujón.
 */
type Seccion = 'local' | 'mesas' | 'usuarios' | 'plan'

export default function Ajustes() {
  const { sesion } = useSesion()

  const plazoleta = sesion?.restaurante.food_court

  const mesas = useQuery({
    queryKey: ['mesas'],
    queryFn: gestionAjustes.mesas,
    enabled: !plazoleta,
  })
  const sinMesas = !plazoleta && !mesas.isLoading && (mesas.data?.length ?? 0) === 0

  // `?seccion=plan` abre directo el plan: a eso enlaza el aviso de límite.
  const [params] = useSearchParams()
  const pedida = params.get('seccion')
  const [seccion, setSeccion] = useState<Seccion | null>(
    pedida === 'plan' || pedida === 'usuarios' || pedida === 'local' ? pedida : null,
  )
  const actual: Seccion = seccion ?? (sinMesas ? 'mesas' : 'local')

  return (
    <div className="p-4 lg:p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-bold text-piedra-900">Ajustes</h1>
        <p className="text-sm text-piedra-500">
          {sesion?.restaurante.name} · plan {sesion?.restaurante.plan.display_name}
        </p>
      </header>

      {sinMesas && actual === 'mesas' && (
        <div className="mb-4 rounded-2xl border border-atencion bg-white p-4">
          <p className="font-semibold text-piedra-900">Empieza por aquí</p>
          <p className="mt-1 text-sm text-piedra-600">
            Sin mesas no se pueden tomar pedidos en el local. Créalas con el número que ya tienen
            pintado o pegado, para que el mesero encuentre la misma que ve delante.
          </p>
        </div>
      )}

      {plazoleta && (
        <p className="mb-4 rounded-2xl border border-piedra-200 bg-white p-4 text-sm text-piedra-700">
          Este local es parte de {plazoleta.name}. Las mesas y los QR los maneja la plazoleta.
        </p>
      )}

      <Pestanas
        actual={actual}
        onCambio={setSeccion}
        opciones={[
          { valor: 'local', texto: 'El local' },
          ...(plazoleta
            ? []
            : [{ valor: 'mesas' as const, texto: 'Mesas y zonas', contador: mesas.data?.length }]),
          { valor: 'usuarios', texto: 'Personal' },
          { valor: 'plan', texto: 'Plan' },
        ]}
      />

      {actual === 'local' && <PanelLocal />}
      {actual === 'mesas' && <PanelMesas />}
      {actual === 'usuarios' && <PanelUsuarios />}
      {actual === 'plan' && (
        <PanelPlan api={gestionPlan} claveQuery={['plan']} moneda={sesion?.restaurante.currency} />
      )}
    </div>
  )
}
