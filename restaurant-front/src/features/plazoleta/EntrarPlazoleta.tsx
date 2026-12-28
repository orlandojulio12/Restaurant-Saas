import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { interpretarError } from '../../api/client'
import type { SesionPlazoletaApi } from '../../api/tipos'
import { AvisoError, BotonPrimario, CampoTexto } from '../../components/ui'
import { useTitulo } from '../../lib/useTitulo'
import Marco from '../auth/Marco'
import { apiPlazoleta } from './clientePlazoleta'
import { useSesionPlazoleta } from './useSesionPlazoleta'

export default function EntrarPlazoleta() {
  useTitulo('Entrar a tu plazoleta')

  const { entrar } = useSesionPlazoleta()
  const navegar = useNavigate()
  const [params] = useSearchParams()

  const [correo, setCorreo] = useState('')
  const [clave, setClave] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(
    params.get('expirada') ? 'Tu sesión expiró. Vuelve a entrar.' : null,
  )

  async function acceder() {
    setEnviando(true)
    setError(null)

    try {
      const { data } = await apiPlazoleta.post<SesionPlazoletaApi & { token: string }>(
        '/auth/plazoleta/login',
        { email: correo, password: clave },
      )

      entrar(data.token, { admin: data.admin, food_court: data.food_court })
      navegar('/plazoleta', { replace: true })
    } catch (e) {
      setError(interpretarError(e).mensaje)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Marco titulo="Entrar" bajada="Administra tu plazoleta.">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          acceder()
        }}
      >
        <CampoTexto
          etiqueta="Correo"
          tipo="email"
          valor={correo}
          onCambio={setCorreo}
          autoComplete="username"
          autoFocus
        />
        <CampoTexto
          etiqueta="Contraseña"
          tipo="password"
          valor={clave}
          onCambio={setClave}
          autoComplete="current-password"
        />

        {error && (
          <div className="mb-4">
            <AvisoError mensaje={error} />
          </div>
        )}

        <BotonPrimario type="submit" disabled={enviando || !correo || !clave} className="w-full">
          {enviando ? 'Entrando…' : 'Entrar'}
        </BotonPrimario>
      </form>

      <p className="mt-6 text-center text-sm text-piedra-500">
        ¿Aún no la has registrado?{' '}
        <Link
          to="/plazoleta/registro"
          className="font-semibold text-marca-700 underline underline-offset-4"
        >
          Registra tu plazoleta
        </Link>
      </p>
    </Marco>
  )
}
