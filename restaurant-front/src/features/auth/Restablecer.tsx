import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, interpretarError } from '../../api/client'
import { useTitulo } from '../../lib/useTitulo'
import Marco from './Marco'

/**
 * Elegir la contraseña nueva desde el enlace del correo.
 *
 * Cambiarla cierra todas las sesiones abiertas de esa cuenta, así que no se
 * entra solo: se vuelve a la pantalla de entrar con el correo ya puesto.
 */
export default function Restablecer() {
  useTitulo('Contraseña nueva')

  const [params] = useSearchParams()
  const token = params.get('token') ?? ''

  const [clave, setClave] = useState('')
  const [repetida, setRepetida] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [listo, setListo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [vencido, setVencido] = useState(token.length !== 64)

  const corta = clave.length > 0 && clave.length < 8
  const distinta = repetida.length > 0 && repetida !== clave

  async function guardar() {
    setEnviando(true)
    setError(null)

    try {
      const { data } = await api.post<{ email: string }>('/auth/reset-password', {
        token,
        password: clave,
        password_confirmation: repetida,
      })

      setListo(data.email)
    } catch (e) {
      const fallo = interpretarError(e)
      const errores = (e as { response?: { data?: { errors?: Record<string, string[]> } } })
        .response?.data?.errors

      if (errores?.token) {
        setVencido(true)
      } else {
        setError(fallo.mensaje)
      }
    } finally {
      setEnviando(false)
    }
  }

  if (listo) {
    return (
      <Marco titulo="Contraseña cambiada" bajada="Ya puedes entrar con la nueva.">
        <p className="text-piedra-700">
          Cerramos las sesiones que tenías abiertas en otros dispositivos, por si alguien más
          tenía la contraseña anterior.
        </p>

        <Link
          to="/entrar"
          // Por el estado y no por la URL: el correo no debe quedar en el historial.
          state={{ correo: listo }}
          className="mt-6 flex min-h-12 items-center justify-center rounded-xl bg-marca-600 px-4
                     font-semibold text-white transition hover:bg-marca-700"
        >
          Entrar
        </Link>
      </Marco>
    )
  }

  if (vencido) {
    return (
      <Marco titulo="El enlace ya no sirve" bajada="Venció o ya se usó.">
        <p className="text-piedra-700">
          Cada enlace dura una hora y sirve una sola vez; si pediste varios, solo vale el último.
          Pide uno nuevo y ábrelo desde el correo más reciente.
        </p>

        <Link
          to="/recuperar"
          className="mt-6 flex min-h-12 items-center justify-center rounded-xl bg-marca-600 px-4
                     font-semibold text-white transition hover:bg-marca-700"
        >
          Pedir otro enlace
        </Link>
      </Marco>
    )
  }

  return (
    <Marco titulo="Elige una contraseña nueva" bajada="Al menos 8 caracteres.">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          guardar()
        }}
        className="flex flex-col gap-4"
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-piedra-700">Contraseña nueva</span>
          <input
            type="password"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            autoComplete="new-password"
            autoFocus
            aria-invalid={corta}
            aria-describedby="ayuda-clave"
            className="min-h-12 rounded-xl border border-piedra-300 bg-white px-3.5 text-piedra-900
                       transition focus:border-marca-500 focus:outline-none"
          />
          <span id="ayuda-clave" className={`text-sm ${corta ? 'text-cancelado' : 'text-piedra-600'}`}>
            {corta ? (8 - clave.length === 1 ? "Te falta 1." : `Te faltan ${8 - clave.length}.`) : 'Mejor una frase que una palabra.'}
          </span>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-piedra-700">Repítela</span>
          <input
            type="password"
            value={repetida}
            onChange={(e) => setRepetida(e.target.value)}
            autoComplete="new-password"
            aria-invalid={distinta}
            aria-describedby={distinta ? 'ayuda-repetida' : undefined}
            className="min-h-12 rounded-xl border border-piedra-300 bg-white px-3.5 text-piedra-900
                       transition focus:border-marca-500 focus:outline-none"
          />
          {distinta && (
            <span id="ayuda-repetida" className="text-sm text-cancelado">
              No coincide con la de arriba.
            </span>
          )}
        </label>

        {error && (
          <p role="alert" className="rounded-lg bg-cancelado-suave px-3 py-2 text-sm text-cancelado">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={enviando || clave.length < 8 || clave !== repetida}
          className="mt-2 min-h-12 rounded-xl bg-marca-600 px-4 font-semibold text-white
                     transition hover:bg-marca-700 disabled:opacity-40"
        >
          {enviando ? 'Guardando…' : 'Guardar la contraseña'}
        </button>
      </form>
    </Marco>
  )
}
