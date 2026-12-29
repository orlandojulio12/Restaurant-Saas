import { useSyncExternalStore } from 'react'
import { onlineManager } from '@tanstack/react-query'

/**
 * Si el panel tiene conexión con el servidor. Lo lleva `onlineManager` de
 * TanStack Query, que escucha al navegador y además se apaga cuando una
 * petición se queda sin respuesta (ver `lib/conexion.ts`): así la franja sale
 * también con el wifi del local encendido y el internet caído.
 */
export function useEnLinea(): boolean {
  return useSyncExternalStore(
    (avisar) => onlineManager.subscribe(avisar),
    () => onlineManager.isOnline(),
    () => true,
  )
}
