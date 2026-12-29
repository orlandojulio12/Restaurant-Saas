import { useMutationState, type Mutation, type QueryClient } from '@tanstack/react-query'
import { pedidosApi, type NuevoPedido } from '../api/pedidos'
import type { Pedido } from '../api/tipos'
import { esFalloDeRed, marcarSinConexion } from './conexion'

/**
 * Pedidos tomados sin conexión.
 *
 * Son mutaciones de TanStack Query con una clave fija y su función registrada
 * en el cliente (`setMutationDefaults`): así, si el móvil se apaga o se recarga
 * la página, la mutación pausada se guarda con el resto de la caché y se
 * reanuda al abrir (`resumePausedMutations`). Cada una lleva un `client_uuid`:
 * si un envío llegó pero se perdió la respuesta, el servidor devuelve el mismo
 * pedido en vez de mandar otro a la cocina.
 *
 * Solo pedidos. Cobrar y cambiar estados siguen pidiendo conexión: hacerlo a
 * ciegas desde dos dispositivos cobraría dos veces la misma mesa.
 */

export const CLAVE_COLA = ['cola-pedido'] as const

export type PedidoEnCola = NuevoPedido & {
  client_uuid: string
  /** Para mostrarlo mientras espera: no viaja al servidor. */
  resumen: { destino: string; unidades: number; total: number }
}

export function registrarColaPedidos(cliente: QueryClient) {
  cliente.setMutationDefaults(CLAVE_COLA, {
    mutationFn: async ({ resumen: _resumen, ...pedido }: PedidoEnCola): Promise<Pedido> => {
      try {
        return await pedidosApi.crear(pedido)
      } catch (e) {
        if (esFalloDeRed(e)) marcarSinConexion()
        throw e
      }
    },
    // Un fallo de red se reintenta (pausado mientras no haya conexión); un 422
    // —el plato se agotó, la mesa ya no existe— no: hay que decírselo a alguien.
    retry: (intentos, error) => esFalloDeRed(error) && intentos < 100,
    retryDelay: (intento) => Math.min(2_000 * 2 ** intento, 30_000),
    // Uno que falló se queda a la vista hasta que alguien lo descarte.
    gcTime: Infinity,
    onSuccess: () => {
      cliente.invalidateQueries({ queryKey: ['mesas'] })
      cliente.invalidateQueries({ queryKey: ['pedidos'] })
    },
  })
}

/** Los que esperan señal y los que no se pudieron enviar. */
export function useColaPedidos() {
  const enCola = useMutationState({
    filters: { mutationKey: CLAVE_COLA, status: 'pending' },
    select: (m) => m as Mutation<Pedido, unknown, PedidoEnCola>,
  })
  const fallidos = useMutationState({
    filters: { mutationKey: CLAVE_COLA, status: 'error' },
    select: (m) => m as Mutation<Pedido, unknown, PedidoEnCola>,
  })

  return { enCola, fallidos }
}

/**
 * Al abrir, reanuda los pedidos que quedaron en cola. `resumePausedMutations`
 * solo toma los marcados como pausados, y uno que estaba reintentando cuando
 * se cerró la app se guarda sin esa marca: se quedaría ahí para siempre.
 * `continue()` sobre uno restaurado lo vuelve a enviar con sus mismos datos
 * —el mismo `client_uuid`—, o lo pausa si sigue sin haber señal.
 */
export function reanudarCola(cliente: QueryClient) {
  for (const m of cliente.getMutationCache().findAll({ mutationKey: CLAVE_COLA, status: 'pending' })) {
    m.continue().catch(() => {})
  }
}

/**
 * UUID v4. `crypto.randomUUID` solo existe en contextos seguros (HTTPS o
 * localhost) y el panel de pruebas va por HTTP; `getRandomValues` sí está.
 */
export function nuevoUuid(): string {
  if (typeof crypto.randomUUID === 'function' && window.isSecureContext) return crypto.randomUUID()

  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')

  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
