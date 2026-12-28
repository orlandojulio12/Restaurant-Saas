import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { interpretarError } from '../../api/client'
import type { SesionPlazoletaApi } from '../../api/tipos'
import { AvisoError, BotonPrimario, CampoTexto } from '../../components/ui'
import { useTitulo } from '../../lib/useTitulo'
import Marco from '../auth/Marco'
import { apiPlazoleta } from './clientePlazoleta'
import { useSesionPlazoleta } from './useSesionPlazoleta'

const CAMPOS = [
  ['food_court_name', 'Nombre de la plazoleta', 'text', 'organization'],
  ['admin_name', 'Tu nombre', 'text', 'name'],
  ['email', 'Correo', 'email', 'email'],
  ['password', 'Contraseña (mínimo 8)', 'password', 'new-password'],
  ['password_confirmation', 'Repite la contraseña', 'password', 'new-password'],
] as const

/** Alta de una plazoleta y su administrador: entra directo. */
export default function RegistroPlazoleta() {
  useTitulo('Registra tu plazoleta')

  const { entrar } = useSesionPlazoleta()
  const navegar = useNavigate()
  const [datos, setDatos] = useState<Record<string, string>>({})
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function registrar() {
    setEnviando(true)
    setError(null)
    setErrores({})

    try {
      const { data } = await apiPlazoleta.post<SesionPlazoletaApi & { token: string }>(
        '/auth/plazoleta/register',
        datos,
      )

      entrar(data.token, { admin: data.admin, food_court: data.food_court })
      navegar('/plazoleta', { replace: true })
    } catch (e) {
      const fallo = interpretarError(e)

      setErrores(fallo.campos ?? {})
      setError(fallo.mensaje)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Marco titulo="Registra tu plazoleta" bajada="Mesas compartidas entre varios locales.">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          registrar()
        }}
      >
        {CAMPOS.map(([clave, etiqueta, tipo, autocompletar]) => (
          <CampoTexto
            key={clave}
            etiqueta={etiqueta}
            tipo={tipo}
            autoComplete={autocompletar}
            required
            valor={datos[clave] ?? ''}
            onCambio={(v) => setDatos((d) => ({ ...d, [clave]: v }))}
            error={errores[clave]?.[0]}
          />
        ))}

        {error && (
          <div className="mb-4">
            <AvisoError mensaje={error} />
          </div>
        )}

        <BotonPrimario type="submit" disabled={enviando} className="w-full">
          {enviando ? 'Creando…' : 'Crear mi plazoleta'}
        </BotonPrimario>
      </form>

      <p className="mt-6 text-center text-sm text-piedra-500">
        ¿Ya tienes cuenta?{' '}
        <Link
          to="/plazoleta/entrar"
          className="font-semibold text-marca-700 underline underline-offset-4"
        >
          Entrar
        </Link>
      </p>
    </Marco>
  )
}
