import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { interpretarError } from '../../api/client'
import { AvisoError, BotonPrimario, CampoTexto } from '../../components/ui'
import { useTitulo } from '../../lib/useTitulo'
import Marco from '../auth/Marco'
import { plataforma } from './clientePlataforma'
import { useSesionPlataforma } from './useSesionPlataforma'

/** Sin registro ni «olvidé mi clave»: la cuenta se crea en el servidor con `platform:admin`. */
export default function EntrarPlataforma() {
  useTitulo('Plataforma')

  const { entrar } = useSesionPlataforma()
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
      const d = await plataforma.login(correo, clave)
      entrar(d.token, d.admin)
      navegar('/plataforma', { replace: true })
    } catch (e) {
      const f = interpretarError(e)
      setError(f.estado === 429 ? 'Demasiados intentos. Espera un minuto.' : f.mensaje)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Marco titulo="Plataforma" bajada="Administración de Talva.">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          acceder()
        }}
      >
        <CampoTexto etiqueta="Correo" tipo="email" valor={correo} onCambio={setCorreo} autoComplete="username" autoFocus />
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
    </Marco>
  )
}
