import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TipoAviso } from '../../api/tipos'
import { canal, conectar } from '../../lib/tiempoReal'

type EventoMesa = {
  table_id: number
  call_type: TipoAviso | null
  called_at: string | null
}

/**
 * Escucha el canal de mesas y refresca el plano cuando algo cambia.
 *
 * `onAviso` salta solo con una llamada que aún no se había anunciado: la mesa
 * emite también por otros cambios, con el aviso todavía pendiente, y sonar cada
 * vez sería contar la misma llamada varias veces.
 *
 * Sin indicador de conexión: el plano se sondea igualmente, así que sin socket
 * solo llega más tarde.
 */
export function useCanalMesas(restauranteId: number | undefined, onAviso?: () => void) {
  const clienteQuery = useQueryClient()
  const alAvisar = useRef(onAviso)
  const anunciados = useRef(new Set<string>())

  useEffect(() => {
    alAvisar.current = onAviso
  })

  useEffect(() => {
    if (!restauranteId) return

    const echo = conectar()
    const nombre = canal(restauranteId, 'tables')

    const suscripcion = echo
      .private(nombre)
      .listen('.table.status.updated', (evento: EventoMesa) => {
        clienteQuery.invalidateQueries({ queryKey: ['mesas'] })

        if (!evento.call_type) return

        const llamada = `${evento.table_id}:${evento.call_type}:${evento.called_at}`
        if (anunciados.current.has(llamada)) return

        anunciados.current.add(llamada)
        alAvisar.current?.()
      })

    return () => {
      suscripcion.stopListening('.table.status.updated')
      echo.leave(nombre)
    }
  }, [restauranteId, clienteQuery])
}
