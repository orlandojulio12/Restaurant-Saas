import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { interpretarError } from '../../api/client'
import type { AudienciaPlan, PlanDePlataforma, PlanPublico } from '../../api/tipos'
import { AvisoError, BotonPrimario, BotonSecundario, CampoTexto, Hoja } from '../../components/ui'
import { Interruptor } from '../ajustes/PanelLocal'
import { plataforma } from './clientePlataforma'
import { Encabezado, Etiqueta } from './piezas'
import { TIPO_CUENTA, pesos } from './formato'

type Limite = 'max_tables' | 'max_products' | 'max_daily_orders' | 'max_locals' | 'max_shared_tables'
type Funcion = 'has_inventory' | 'has_reports' | 'has_financials' | 'has_menu_import' | 'has_whatsapp'

const LIMITES: Record<AudienciaPlan, [Limite, string][]> = {
  restaurant: [
    ['max_tables', 'Mesas'],
    ['max_products', 'Productos'],
    ['max_daily_orders', 'Pedidos al día'],
  ],
  food_court: [
    ['max_locals', 'Locales'],
    ['max_shared_tables', 'Mesas compartidas'],
  ],
}

const FUNCIONES: [Funcion, string][] = [
  ['has_inventory', 'Inventario'],
  ['has_reports', 'Reportes'],
  ['has_financials', 'Finanzas'],
  ['has_menu_import', 'Carta desde foto'],
  ['has_whatsapp', 'Bot de WhatsApp'],
]

/**
 * Los planes a la venta. Lo que se guarda aquí manda desde ya en los límites y
 * sale en los paneles de los clientes; los pagos hechos guardan su propio importe.
 */
export default function Planes() {
  const planes = useQuery({ queryKey: ['plataforma', 'planes'], queryFn: plataforma.planes })
  const [editando, setEditando] = useState<PlanDePlataforma | AudienciaPlan | null>(null)

  return (
    <div className="p-4 lg:p-6">
      <Encabezado titulo="Planes" bajada="Precios y límites. Los cambios aplican de inmediato." />

      {planes.error && <AvisoError mensaje={interpretarError(planes.error).mensaje} />}
      {!planes.data ? (
        <div className="h-64 animate-pulse rounded-[14px] bg-piedra-200" />
      ) : (
        (['restaurant', 'food_court'] as const).map((aud) => (
          <section key={aud} className="mb-8">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-tinta">{aud === 'restaurant' ? 'Restaurantes' : 'Plazoletas'}</h2>
              <BotonSecundario onClick={() => setEditando(aud)}>+ Plan</BotonSecundario>
            </div>
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {planes.data
                .filter((p) => p.audience === aud)
                .map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => setEditando(p)}
                      className={`flex h-full w-full flex-col rounded-[14px] border bg-white p-5 text-left transition hover:border-verde ${
                        p.is_active ? 'border-linea' : 'border-dashed border-linea opacity-70'
                      }`}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="font-bold text-tinta">{p.display_name}</span>
                        {!p.is_active && <Etiqueta tono="arena">Oculto</Etiqueta>}
                        {p.protected && <Etiqueta tono="verde">Por defecto</Etiqueta>}
                      </span>
                      <span className="text-xs text-tinta-suave">{p.name}</span>
                      <span className="cifras mt-3 text-tinta">
                        <span className="text-xl font-extrabold">{pesos(p.price_monthly)}</span>
                        <span className="text-sm text-tinta-suave"> / mes · {pesos(p.price_yearly)} / año</span>
                      </span>
                      <span className="mt-3 flex flex-wrap gap-1.5">
                        {LIMITES[aud].map(([k, t]) => (
                          <Etiqueta key={k} tono="arena">
                            {t}: {p[k] > 0 ? p[k] : '∞'}
                          </Etiqueta>
                        ))}
                        {aud === 'restaurant' &&
                          FUNCIONES.filter(([k]) => p[k]).map(([k, t]) => (
                            <Etiqueta key={k} tono="verde">{t}</Etiqueta>
                          ))}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}

      {editando && <Editor plan={typeof editando === 'string' ? null : editando} audiencia={typeof editando === 'string' ? editando : editando.audience} onCerrar={() => setEditando(null)} />}
    </div>
  )
}

function Editor({ plan, audiencia, onCerrar }: { plan: PlanDePlataforma | null; audiencia: AudienciaPlan; onCerrar: () => void }) {
  const clienteQuery = useQueryClient()
  const [datos, setDatos] = useState<Partial<PlanPublico>>(
    plan ?? {
      name: '',
      audience: audiencia,
      display_name: '',
      price_monthly: 0,
      price_yearly: 0,
      max_tables: 0,
      max_products: 0,
      max_daily_orders: 0,
      max_locals: 0,
      max_shared_tables: 0,
      has_inventory: false,
      has_reports: false,
      has_financials: false,
      has_menu_import: false,
      has_whatsapp: false,
      is_active: true,
    },
  )
  const [error, setError] = useState<string | null>(null)

  const cambiar = <K extends keyof PlanPublico>(k: K, v: PlanPublico[K]) => setDatos((d) => ({ ...d, [k]: v }))
  const numero = (v: string) => Math.max(0, Number(v) || 0)

  const guardar = useMutation({
    mutationFn: () => {
      const { id: _id, protected: _p, ...resto } = datos as PlanDePlataforma
      void _id
      void _p
      return plan ? plataforma.editarPlan(plan.id, { ...resto, name: undefined, audience: undefined }) : plataforma.crearPlan(resto)
    },
    onSuccess: () => {
      clienteQuery.invalidateQueries({ queryKey: ['plataforma'] })
      onCerrar()
    },
    onError: (e) => {
      const f = interpretarError(e)
      setError(f.campos ? Object.values(f.campos)[0][0] : f.mensaje)
    },
  })

  return (
    <Hoja
      titulo={plan ? `Editar ${plan.display_name}` : `Nuevo plan de ${TIPO_CUENTA[audiencia].toLowerCase()}`}
      bajada="0 en un límite = sin límite."
      onCerrar={onCerrar}
      pie={
        <div className="flex gap-2">
          <BotonSecundario className="flex-1" onClick={onCerrar}>Cancelar</BotonSecundario>
          <BotonPrimario className="flex-1" disabled={guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending ? 'Guardando…' : 'Guardar'}
          </BotonPrimario>
        </div>
      }
    >
      {!plan && (
        <CampoTexto
          etiqueta="Identificador"
          ayuda="(sin espacios; no se cambia luego)"
          valor={datos.name ?? ''}
          onCambio={(v) => cambiar('name', v.toLowerCase().replace(/[^a-z0-9_-]/g, '_'))}
          placeholder={audiencia === 'food_court' ? 'plazoleta_plus' : 'plus'}
        />
      )}
      <CampoTexto etiqueta="Nombre visible" valor={datos.display_name ?? ''} onCambio={(v) => cambiar('display_name', v)} />
      <div className="grid grid-cols-2 gap-3">
        <CampoTexto etiqueta="Precio mensual" tipo="number" min={0} valor={String(datos.price_monthly ?? 0)} onCambio={(v) => cambiar('price_monthly', numero(v))} />
        <CampoTexto etiqueta="Precio anual" tipo="number" min={0} valor={String(datos.price_yearly ?? 0)} onCambio={(v) => cambiar('price_yearly', numero(v))} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {LIMITES[audiencia].map(([k, t]) => (
          <CampoTexto key={k} etiqueta={t} tipo="number" min={0} valor={String(datos[k] ?? 0)} onCambio={(v) => cambiar(k, numero(v))} />
        ))}
      </div>

      {audiencia === 'restaurant' && (
        <fieldset className="mb-4">
          <legend className="mb-1 text-sm font-semibold text-piedra-800">Funciones</legend>
          {FUNCIONES.map(([k, t]) => (
            <Interruptor key={k} etiqueta={t} activo={Boolean(datos[k])} onCambio={(v) => cambiar(k, v)} />
          ))}
        </fieldset>
      )}

      <Interruptor
        etiqueta="A la venta"
        ayuda={plan?.protected ? 'El plan por defecto no se puede ocultar: es al que vuelve quien no renueva.' : 'Oculto, nadie lo puede pedir; quien lo tiene lo conserva.'}
        activo={datos.is_active ?? true}
        onCambio={(v) => cambiar('is_active', v)}
        deshabilitado={plan?.protected}
      />

      {error && <div className="mt-3"><AvisoError mensaje={error} /></div>}
    </Hoja>
  )
}
