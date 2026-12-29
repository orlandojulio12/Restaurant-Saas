import type { Query } from '@tanstack/react-query'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client'
import { CLAVE_COLA } from './colaPedidos'

/**
 * Lo que el panel y la carta guardan en el dispositivo para abrir sin señal.
 *
 * Solo lo que hace falta para seguir atendiendo: la sala, la carta, los pedidos
 * y los ajustes. Reportes, finanzas o inventario no: cifras viejas presentadas
 * como actuales confunden más de lo que ayudan, y ocupan sitio en un
 * `localStorage` que no da para mucho más de 5 MB.
 */
const CLAVE = 'rd_cache'

/** Primer elemento de la clave de las consultas que se guardan. */
const GUARDADAS = new Set([
  'mesas',
  'productos',
  'categorias',
  'pedidos',
  'pedido',
  'mesa-pedidos',
  'ajustes',
  'menu-publico',
  'lote-publico',
  'carta-ajena',
])

/** Un día: la carta de ayer sirve; la de la semana pasada ya no. */
export const VIDA_CACHE = 24 * 60 * 60 * 1000

const persistidor = createSyncStoragePersister({
  storage: typeof window === 'undefined' ? undefined : window.localStorage,
  key: CLAVE,
  // Escribir en cada cambio bloquea el hilo; un segundo basta.
  throttleTime: 1000,
})

export const opcionesPersistencia: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister: persistidor,
  maxAge: VIDA_CACHE,
  // Una versión nueva puede cambiar la forma de lo guardado: se descarta.
  buster: import.meta.env.VITE_APP_VERSION ?? 'v1',
  dehydrateOptions: {
    shouldDehydrateQuery: (q: Query) =>
      q.state.status === 'success' && GUARDADAS.has(String(q.queryKey[0])),
    // Los pedidos en cola se guardan mientras esperan, también si el móvil se
    // apaga; los ya enviados o rechazados no.
    shouldDehydrateMutation: (m) =>
      m.state.status === 'pending' && m.options.mutationKey?.[0] === CLAVE_COLA[0],
  },
}

export function olvidarCache() {
  localStorage.removeItem(CLAVE)
}
