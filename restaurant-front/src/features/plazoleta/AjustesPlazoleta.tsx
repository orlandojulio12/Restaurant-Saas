import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { interpretarError } from '../../api/client'
import type { Plazoleta } from '../../api/tipos'
import { AvisoError, BotonPrimario, CampoTexto } from '../../components/ui'
import { Interruptor, PanelMarca } from '../ajustes/PanelLocal'
import { gestionPlazoleta, type DatosPlazoleta } from './clientePlazoleta'
import { useSesionPlazoleta } from './useSesionPlazoleta'

/** Datos, marca y reglas de la plazoleta. */
export default function AjustesPlazoleta() {
  const { data, error } = useQuery({
    queryKey: ['plazoleta', 'datos'],
    queryFn: gestionPlazoleta.leer,
  })

  return (
    <div className="p-4 lg:p-6">
      <header className="mb-4">
        <h1 className="text-2xl font-bold text-piedra-900">Ajustes</h1>
        <p className="text-sm text-piedra-500">Los datos y las reglas de tu plazoleta.</p>
      </header>

      {data ? (
        <Formulario plazoleta={data} />
      ) : error ? (
        <AvisoError mensaje={interpretarError(error).mensaje} />
      ) : (
        <div className="h-64 animate-pulse rounded-2xl bg-piedra-200" />
      )}
    </div>
  )
}

function Formulario({ plazoleta }: { plazoleta: Plazoleta }) {
  const clienteQuery = useQueryClient()
  const { actualizar } = useSesionPlazoleta()

  const [datos, setDatos] = useState<DatosPlazoleta>({
    name: plazoleta.name,
    address: plazoleta.address ?? '',
    brand_color: plazoleta.brand_color ?? '',
    table_code_required: plazoleta.table_code_required,
    waiter_confirm: plazoleta.waiter_confirm,
    staff_cross_orders: plazoleta.staff_cross_orders,
  })
  const [logo, setLogo] = useState<File | null>(null)
  const [portada, setPortada] = useState<File | null>(null)
  const [quitarLogo, setQuitarLogo] = useState(false)
  const [quitarPortada, setQuitarPortada] = useState(false)
  // Los <input type="file"> no se vacían solos: cambiar la clave los remonta.
  const [version, setVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [guardado, setGuardado] = useState(false)

  const cambiar = <K extends keyof DatosPlazoleta>(clave: K, valor: DatosPlazoleta[K]) =>
    setDatos((d) => ({ ...d, [clave]: valor }))

  const guardar = useMutation({
    mutationFn: () =>
      gestionPlazoleta.guardar(datos, {
        logo,
        cover: portada,
        remove_logo: quitarLogo,
        remove_cover: quitarPortada,
      }),
    onSuccess: (nueva) => {
      clienteQuery.setQueryData(['plazoleta', 'datos'], nueva)
      actualizar({ name: nueva.name, logo_url: nueva.logo_url })
      setLogo(null)
      setPortada(null)
      setQuitarLogo(false)
      setQuitarPortada(false)
      setVersion((v) => v + 1)
      setGuardado(true)
      setTimeout(() => setGuardado(false), 2500)
    },
    onError: (e) => {
      const fallo = interpretarError(e)
      setError(Object.values(fallo.campos ?? {})[0]?.[0] ?? fallo.mensaje)
    },
  })

  const logoUrl = quitarLogo ? null : plazoleta.logo_url
  const portadaUrl = quitarPortada ? null : plazoleta.cover_url

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        guardar.mutate()
      }}
      className="flex max-w-2xl flex-col gap-4"
    >
      <section className="rounded-2xl border border-piedra-200 bg-white p-5">
        <h2 className="mb-4 font-semibold text-piedra-900">Datos de la plazoleta</h2>

        <CampoTexto etiqueta="Nombre" required valor={datos.name} onCambio={(v) => cambiar('name', v)} />
        <CampoTexto
          etiqueta="Dirección"
          valor={datos.address}
          onCambio={(v) => cambiar('address', v)}
        />

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-piedra-700">Logo</span>
          <div className="flex items-center gap-3">
            {logoUrl && !logo && (
              <img src={logoUrl} alt="" className="h-14 w-14 rounded-xl object-cover" />
            )}
            <input
              key={version}
              type="file"
              accept="image/*"
              onChange={(e) => {
                setLogo(e.target.files?.[0] ?? null)
                setQuitarLogo(false)
              }}
              className="min-w-0 text-sm text-piedra-600 file:mr-3 file:rounded-lg file:border-0
                         file:bg-piedra-100 file:px-3 file:py-2 file:text-sm file:font-semibold"
            />
          </div>
        </label>
        {logoUrl && !logo && <Quitar texto="Quitar logo" onClick={() => setQuitarLogo(true)} />}
      </section>

      <PanelMarca
        key={version}
        color={datos.brand_color}
        onColor={(v) => cambiar('brand_color', v)}
        nombre={datos.name || plazoleta.name}
        logoUrl={logoUrl}
        portadaUrl={portadaUrl}
        portada={portada}
        onPortada={(f) => {
          setPortada(f)
          setQuitarPortada(false)
        }}
      />
      {portadaUrl && !portada && (
        <Quitar texto="Quitar portada" onClick={() => setQuitarPortada(true)} />
      )}

      <section className="rounded-2xl border border-piedra-200 bg-white p-5">
        <h2 className="mb-4 font-semibold text-piedra-900">Cómo funciona la plazoleta</h2>

        <div className="flex flex-col gap-4">
          <Interruptor
            etiqueta="Pedir código de mesa"
            activo={datos.table_code_required}
            onCambio={(v) => cambiar('table_code_required', v)}
          />
          <Interruptor
            etiqueta="El mesero confirma los pedidos del QR"
            activo={datos.waiter_confirm}
            onCambio={(v) => cambiar('waiter_confirm', v)}
          />
          <Interruptor
            etiqueta="Los meseros toman pedidos de cualquier local"
            activo={datos.staff_cross_orders}
            onCambio={(v) => cambiar('staff_cross_orders', v)}
          />
        </div>
      </section>

      {error && <AvisoError mensaje={error} />}

      <div className="flex items-center gap-3">
        <BotonPrimario type="submit" disabled={guardar.isPending}>
          {guardar.isPending ? 'Guardando…' : 'Guardar cambios'}
        </BotonPrimario>

        {guardado && <span className="text-sm font-semibold text-listo">Guardado</span>}
      </div>
    </form>
  )
}

function Quitar({ texto, onClick }: { texto: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-11 self-start text-sm font-medium text-piedra-500 underline underline-offset-4"
    >
      {texto}
    </button>
  )
}
