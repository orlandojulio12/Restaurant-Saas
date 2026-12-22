import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { canal, conectar } from '../../lib/tiempoReal'

export type EstadoConexion = 'conectando' | 'conectado' | 'caido'

/**
 * Escucha el canal de cocina y refresca la lista cuando algo cambia.
 *
 * Se invalida la consulta en vez de aplicar el evento al estado local: el
 * payload del evento es un resumen, y en cocina prefiero una lista que siempre
 * refleje la base a una que se desincronice sin avisar.
 */
export function useCanalCocina(restauranteId: number | undefined, onNuevo?: () => void) {
  const clienteQuery = useQueryClient()
  const [conexion, setConexion] = useState<EstadoConexion>('conectando')
  const alNuevo = useRef(onNuevo)
  alNuevo.current = onNuevo

  useEffect(() => {
    if (!restauranteId) return

    const echo = conectar()
    const nombre = canal(restauranteId, 'kitchen')

    const refrescar = () => clienteQuery.invalidateQueries({ queryKey: ['pedidos', 'cocina'] })

    const suscripcion = echo
      .private(nombre)
      .listen('.order.created', () => {
        refrescar()
        alNuevo.current?.()
      })
      .listen('.order.status.updated', refrescar)

    // El estado del socket se muestra en pantalla: si la cocina deja de recibir
    // pedidos, tiene que enterarse en el momento, no cuando alguien reclame.
    const socket = echo.connector.pusher

    const marcar = (estado: EstadoConexion) => () => setConexion(estado)

    socket.connection.bind('connected', marcar('conectado'))
    socket.connection.bind('connecting', marcar('conectando'))
    socket.connection.bind('unavailable', marcar('caido'))
    socket.connection.bind('failed', marcar('caido'))
    socket.connection.bind('disconnected', marcar('caido'))

    if (socket.connection.state === 'connected') setConexion('conectado')

    return () => {
      suscripcion.stopListening('.order.created')
      suscripcion.stopListening('.order.status.updated')
      echo.leave(nombre)
    }
  }, [restauranteId, clienteQuery])

  return conexion
}
