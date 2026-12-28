import { useSyncExternalStore } from 'react'

function suscribir(avisar: () => void) {
  window.addEventListener('online', avisar)
  window.addEventListener('offline', avisar)
  return () => {
    window.removeEventListener('online', avisar)
    window.removeEventListener('offline', avisar)
  }
}

/**
 * Si el dispositivo tiene red. `navigator.onLine` solo sabe si hay red, no si
 * el servidor contesta, pero el caso que importa —el wifi del local se cae— sí
 * lo detecta, y avisar evita que el mesero toque «Guardar» cinco veces.
 */
export function useEnLinea(): boolean {
  return useSyncExternalStore(suscribir, () => navigator.onLine, () => true)
}
