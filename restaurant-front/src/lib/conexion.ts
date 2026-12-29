import { AxiosError } from 'axios'
import { onlineManager } from '@tanstack/react-query'

/**
 * Si el servidor contesta, no solo si hay red.
 *
 * `navigator.onLine` solo sabe si el dispositivo está conectado a algo: con el
 * wifi del local encendido y el internet caído dice que sí. Por eso, cuando una
 * petición falla sin respuesta, se marca el panel sin conexión a mano y se
 * sondea el servidor hasta que vuelva. TanStack Query pausa entonces las
 * consultas y los pedidos en cola, y los reanuda solo al volver.
 */

/** Sin respuesta del servidor, o el proxy diciendo que la API no está. */
export function esFalloDeRed(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return false
  if (!error.response) return true

  return error.response.status === 502 || error.response.status === 504
}

let sonda: ReturnType<typeof setInterval> | null = null

async function servidorResponde(): Promise<boolean> {
  try {
    // `/up` es la salud de Laravel: nginx (y Vite en desarrollo) la reenvían a
    // la API, y el service worker no la intercepta.
    const r = await fetch('/up', { cache: 'no-store' })
    return r.ok
  } catch {
    return false
  }
}

export function marcarSinConexion() {
  if (!onlineManager.isOnline()) return

  onlineManager.setOnline(false)

  sonda ??= setInterval(async () => {
    if (await servidorResponde()) {
      if (sonda) clearInterval(sonda)
      sonda = null
      onlineManager.setOnline(true)
    }
  }, 10_000)
}

// El evento del navegador vuelve a poner en línea y para la sonda: si de verdad
// no hay internet, la próxima petición que falle la vuelve a encender.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (sonda) clearInterval(sonda)
    sonda = null
  })
}

/** 422 `agotado`: un plato u opción se acabó desde que se cargó la carta. */
export function esAgotado(error: unknown): boolean {
  return (
    error instanceof AxiosError &&
    error.response?.status === 422 &&
    (error.response.data as { error?: string } | undefined)?.error === 'agotado'
  )
}
