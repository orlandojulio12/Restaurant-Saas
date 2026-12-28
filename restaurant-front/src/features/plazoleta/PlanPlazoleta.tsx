import PanelPlan from '../../components/plan/PanelPlan'
import { planPlazoleta } from './clientePlazoleta'
import { useSesionPlazoleta } from './useSesionPlazoleta'

/**
 * El plan del lote. Va aparte del de cada local: aquí se paga por cuántos
 * locales se unen y cuántas mesas compartidas hay; lo de cada cocina, cada
 * local lo paga en su propio panel.
 */
export default function PlanPlazoleta() {
  const { sesion } = useSesionPlazoleta()

  return (
    <div className="p-4 lg:p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-bold text-piedra-900">Plan</h1>
        <p className="text-sm text-piedra-500">
          El de la plazoleta. Cada local tiene el suyo aparte, para su menú y sus pedidos.
        </p>
      </header>

      <PanelPlan
        api={planPlazoleta}
        claveQuery={['plazoleta', 'plan']}
        moneda={sesion?.food_court.currency}
      />
    </div>
  )
}
