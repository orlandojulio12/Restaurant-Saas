import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { interpretarError } from '../../api/client'
import { AvisoError, BotonPrimario, BotonSecundario, Vacio } from '../../components/ui'
import { gestionPlazoleta } from './clientePlazoleta'
import { useSesionPlazoleta } from './useSesionPlazoleta'

/** El código para que entren locales, y los que ya están dentro. */
export default function Locales() {
  const clienteQuery = useQueryClient()
  const { sesion, actualizar } = useSesionPlazoleta()
  const [error, setError] = useState<string | null>(null)
  const [copiado, setCopiado] = useState<'codigo' | 'enlace' | null>(null)

  // El código se lee del lote y no de la sesión: pudo cambiarse en otro equipo.
  const plazoleta = useQuery({ queryKey: ['plazoleta', 'datos'], queryFn: gestionPlazoleta.leer })
  const locales = useQuery({ queryKey: ['plazoleta', 'locales'], queryFn: gestionPlazoleta.locales })

  const codigo = plazoleta.data?.join_code ?? sesion!.food_court.join_code
  const enlace = `${window.location.origin}/registro?codigo=${codigo}`

  const cambiarCodigo = useMutation({
    mutationFn: gestionPlazoleta.cambiarCodigo,
    onSuccess: ({ join_code }) => {
      actualizar({ join_code })
      return clienteQuery.invalidateQueries({ queryKey: ['plazoleta', 'datos'] })
    },
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  const sacar = useMutation({
    mutationFn: gestionPlazoleta.sacarLocal,
    onSuccess: () => clienteQuery.invalidateQueries({ queryKey: ['plazoleta', 'locales'] }),
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  async function copiar(que: 'codigo' | 'enlace', texto: string) {
    setError(null)

    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(que)
      setTimeout(() => setCopiado(null), 2500)
    } catch {
      // Sin HTTPS el navegador no deja escribir en el portapapeles.
      setError('No se pudo copiar. Selecciona el texto y cópialo a mano.')
    }
  }

  const lista = locales.data ?? []

  return (
    <div className="flex flex-col gap-6 p-4 lg:p-6">
      <header>
        <h1 className="text-2xl font-bold text-piedra-900">Locales</h1>
        <p className="text-sm text-piedra-500">Los negocios que comparten tus mesas.</p>
      </header>

      {error && <AvisoError mensaje={error} />}

      <section className="max-w-2xl rounded-2xl border border-piedra-200 bg-white p-5">
        <h2 className="font-semibold text-piedra-900">Código de la plazoleta</h2>
        <p className="text-sm text-piedra-500">
          Cada local lo escribe al registrarse para quedar dentro.
        </p>

        <p className="cifras my-4 text-4xl font-bold break-all text-piedra-900 sm:text-5xl">
          {codigo}
        </p>

        <div className="flex flex-wrap gap-2">
          <BotonPrimario onClick={() => copiar('codigo', codigo)}>
            {copiado === 'codigo' ? 'Copiado' : 'Copiar'}
          </BotonPrimario>
          <BotonSecundario
            disabled={cambiarCodigo.isPending}
            onClick={() => {
              setError(null)
              if (confirm('El código actual dejará de servir para registrar locales nuevos.')) {
                cambiarCodigo.mutate()
              }
            }}
          >
            Cambiar código
          </BotonSecundario>
        </div>

        <div className="mt-5 border-t border-piedra-200 pt-4">
          <p className="text-sm font-medium text-piedra-700">Enlace para compartir</p>
          <code className="mt-1.5 block rounded-lg bg-piedra-100 px-3 py-2 text-sm break-all text-piedra-700">
            {enlace}
          </code>
          <BotonSecundario className="mt-2" onClick={() => copiar('enlace', enlace)}>
            {copiado === 'enlace' ? 'Copiado' : 'Copiar enlace'}
          </BotonSecundario>
        </div>
      </section>

      <section className="max-w-2xl">
        <h2 className="mb-3 font-semibold text-piedra-900">En la plazoleta</h2>

        {locales.isLoading ? (
          <div className="h-32 animate-pulse rounded-2xl bg-piedra-200" />
        ) : locales.isError ? (
          <AvisoError mensaje={interpretarError(locales.error).mensaje} />
        ) : lista.length === 0 ? (
          <Vacio
            titulo="Todavía no hay locales"
            texto="Comparte el código o el enlace para que se registren."
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {lista.map((local) => (
              <li
                key={local.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border
                           border-piedra-200 bg-white p-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {local.logo_url && (
                    <img src={local.logo_url} alt="" className="h-11 w-11 rounded-lg object-cover" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-piedra-900">{local.name}</p>
                    {!local.is_active && <p className="text-xs text-piedra-500">Inactivo</p>}
                  </div>
                </div>

                <button
                  disabled={sacar.isPending}
                  onClick={() => {
                    setError(null)
                    if (confirm(`¿Sacar a "${local.name}" de la plazoleta?`)) sacar.mutate(local.id)
                  }}
                  className="min-h-11 rounded-lg px-3 text-sm font-semibold text-cancelado
                             transition hover:bg-cancelado-suave disabled:opacity-40"
                >
                  Sacar de la plazoleta
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
