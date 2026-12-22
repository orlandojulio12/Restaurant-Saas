import axios from 'axios'
import type { ErrorMesaPub } from '../../api/tipos'

// Cliente propio, sin el interceptor que redirige al login: aquí no hay sesión
// que expirar y un 401 no debe sacar a nadie a ninguna parte.
export const publico = axios.create({ baseURL: '/api', headers: { Accept: 'application/json' } })

/**
 * Por qué falló una ruta de la mesa.
 *
 * Los dos 429 no son lo mismo: el del código trae `error` y `retry_after`; el
 * límite de peticiones de Laravel llega pelado y solo pide ir más despacio.
 */
export type FalloMesa =
  | { tipo: 'codigo' }
  | { tipo: 'abierta' }
  | { tipo: 'bloqueado'; minutos: number }
  | { tipo: 'espera' }
  | { tipo: 'otro' }

export function falloDeMesa(error: unknown): FalloMesa {
  if (!axios.isAxiosError<ErrorMesaPub>(error) || !error.response) return { tipo: 'otro' }

  const { status, data } = error.response

  if (data?.error === 'codigo_mesa') return { tipo: 'codigo' }
  if (data?.error === 'mesa_abierta') return { tipo: 'abierta' }
  if (data?.error === 'codigo_bloqueado') {
    return { tipo: 'bloqueado', minutos: Math.max(1, Math.ceil(data.retry_after / 60)) }
  }

  return status === 429 ? { tipo: 'espera' } : { tipo: 'otro' }
}

/** El mismo fallo, dicho al comensal. `otro` es lo que no tiene causa conocida. */
export function textoDeFallo(fallo: FalloMesa, otro: string): string {
  switch (fallo.tipo) {
    case 'codigo':
      return 'Código incorrecto.'
    case 'bloqueado':
      return `Demasiados intentos, espera ${fallo.minutos} min.`
    case 'espera':
      return 'Espera un momento y vuelve a intentarlo.'
    default:
      return otro
  }
}
