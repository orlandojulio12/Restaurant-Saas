import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, interpretarError } from '../../api/client'
import { useTitulo } from '../../lib/useTitulo'
import Marco from './Marco'

/**
 * Pedir el enlace para elegir una contraseña nueva.
 *
 * La respuesta es la misma exista o no la cuenta: el backend no lo dice, y esta
 * pantalla tampoco lo insinúa.
 */
export default function Recuperar() {
  useTitulo('Recuperar la contraseña')

  const [correo, setCorreo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function pedir() {
    setEnviando(true)
    setError(null)

    try {
      await api.post('/auth/forgot-password', { email: correo.trim() })
      setEnviado(true)
    } catch (e) {
      const fallo = interpretarError(e)

      setError(
        fallo.estado === 429
          ? 'Ya pediste varios enlaces. Revisa tu correo o vuelve a intentarlo en una hora.'
          : fallo.mensaje,
      )
    } finally {
      setEnviando(false)
    }
  }

  if (enviado) {
    return (
      <Marco titulo="Revisa tu correo" bajada="Te mandamos un enlace si el correo tiene una cuenta.">
        <div className="flex flex-col gap-4 text-piedra-700">
          <p>
            Si <strong className="text-piedra-900">{correo.trim()}</strong> tiene una cuenta en
            Talva, en unos minutos te llega un enlace para elegir una contraseña nueva. Dura una
            hora y sirve una sola vez.
          </p>
          <p className="text-sm text-piedra-600">
            ¿No aparece? Mira en la carpeta de spam o promociones antes de pedir otro.
          </p>
        </div>

        <Link
          to="/entrar"
          className="mt-6 flex min-h-12 items-center justify-center rounded-xl bg-marca-600 px-4
                     font-semibold text-white transition hover:bg-marca-700"
        >
          Volver a entrar
        </Link>
      </Marco>
    )
  }

  return (
    <Marco titulo="¿Olvidaste la contraseña?" bajada="Escribe tu correo y te mandamos un enlace.">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          pedir()
        }}
        className="flex flex-col gap-4"
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-piedra-700">Correo</span>
          <input
            type="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            autoComplete="username"
            autoFocus
            required
            className="min-h-12 rounded-xl border border-piedra-300 bg-white px-3.5 text-piedra-900
                       transition focus:border-marca-500 focus:outline-none"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-lg bg-cancelado-suave px-3 py-2 text-sm text-cancelado">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={enviando || !correo.trim()}
          className="mt-2 min-h-12 rounded-xl bg-marca-600 px-4 font-semibold text-white
                     transition hover:bg-marca-700 disabled:opacity-40"
        >
          {enviando ? 'Enviando…' : 'Enviarme el enlace'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-piedra-600">
        <Link
          to="/entrar"
          className="inline-flex min-h-11 items-center font-semibold text-marca-700 underline underline-offset-4"
        >
          Volver a entrar
        </Link>
      </p>
    </Marco>
  )
}
