import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, interpretarError } from '../../api/client'
import { BotonPrimario, CampoTexto } from '../../components/ui'
import { useTitulo } from '../../lib/useTitulo'
import Marco from './Marco'
import { useSesion } from './SesionContext'

const CAMPOS = [
  ['restaurant_name', 'Nombre del restaurante', 'text', 'organization'],
  ['admin_name', 'Tu nombre', 'text', 'name'],
  ['email', 'Correo', 'email', 'email'],
  ['password', 'Contraseña (mínimo 8)', 'password', 'new-password'],
  ['password_confirmation', 'Repite la contraseña', 'password', 'new-password'],
] as const

/** Alta de un restaurante: crea la cuenta en el plan Gratis y entra directo. */
export default function Registro() {
  useTitulo('Crea tu carta digital gratis')

  const { entrar } = useSesion()
  const navegar = useNavigate()
  // El enlace de invitación de una plazoleta llega como /registro?codigo=LOTE-4821.
  const [params] = useSearchParams()
  const [codigo, setCodigo] = useState(params.get('codigo') ?? '')
  const conCodigo = codigo.trim() !== ''
  const [datos, setDatos] = useState<Record<string, string>>({})
  const [errores, setErrores] = useState<Record<string, string[]>>({})
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  async function registrar() {
    setEnviando(true)
    setError(null)
    setErrores({})

    try {
      const { data } = await api.post('/auth/register', {
        ...datos,
        food_court_code: conCodigo ? codigo.trim() : undefined,
      })

      entrar(data.token, { usuario: data.user, restaurante: data.restaurant })
      navegar('/', { replace: true })
    } catch (e) {
      const fallo = interpretarError(e)

      setErrores(fallo.campos ?? {})
      setError(fallo.mensaje)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Marco titulo="Crea tu carta" bajada="14 días de Pro gratis, sin tarjeta.">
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

        <CampoTexto
          etiqueta="Código de plazoleta"
          ayuda="(opcional)"
          placeholder="LOTE-4821"
          autoComplete="off"
          valor={codigo}
          onCambio={setCodigo}
          error={errores.food_court_code?.[0]}
        />

        {conCodigo && (
          <p className="mb-4 text-sm text-piedra-600">Moneda y horario los pone la plazoleta.</p>
        )}

        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-cancelado-suave px-3 py-2 text-sm text-cancelado">
            {error}
          </p>
        )}

        <BotonPrimario type="submit" disabled={enviando} className="w-full">
          {enviando ? 'Creando…' : 'Crear mi cuenta'}
        </BotonPrimario>
      </form>

      <p className="mt-6 text-center text-sm text-piedra-500">
        ¿Ya tienes cuenta?{' '}
        <Link to="/entrar" className="font-semibold text-marca-700 underline underline-offset-4">
          Entrar
        </Link>
      </p>
    </Marco>
  )
}
