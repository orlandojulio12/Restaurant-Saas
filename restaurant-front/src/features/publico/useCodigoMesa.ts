import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AbrirMesaPub } from '../../api/tipos'
import { publico } from './clientePublico'

/**
 * El código de la mesa: quien escanea primero la abre y lo recibe; los demás lo
 * escriben.
 *
 * El código guardado lo pone el llamador (`useRecordado`), así que recargar no
 * lo vuelve a pedir. Tiene tres valores: `null` (móvil recién llegado, se abre
 * solo), el código, o `''` (el que tenía dejó de valer). Con `''` no se abre
 * nada sin un toque: quien acaba de pagar y sigue con la carta en la mano
 * volvería a ocupar la mesa sin querer, incluso después de recargar. El `''`
 * se queda guardado hasta que llega un código de verdad; el toque no se guarda.
 */
export function useCodigoMesa({
  base,
  codigoMesa,
  requerido,
  codigo,
  setCodigo,
}: {
  /** `/menu/{local}` o `/lote/{lote}`: de quién es la mesa. */
  base: string
  codigoMesa: string
  /** Hay una mesa reconocida y el restaurante pide código. */
  requerido: boolean
  codigo: string | null
  setCodigo: React.Dispatch<React.SetStateAction<string | null>>
}) {
  const cliente = useQueryClient()
  const claveAbrir = ['abrir-mesa', base, codigoMesa]
  const [pidioAbrir, setPidioAbrir] = useState(false)

  // Es un POST, pero va como consulta para que salga una sola vez: un efecto
  // lanzado dos veces se respondería a sí mismo "esta mesa ya está abierta".
  const apertura = useQuery({
    queryKey: claveAbrir,
    queryFn: async () => {
      const { data } = await publico.post<AbrirMesaPub>(`${base}/mesa/${codigoMesa}/abrir`)
      if (data.code) setCodigo(data.code)
      return data
    },
    enabled: requerido && (codigo === null || (codigo === '' && pidioAbrir)),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  /** Abrir porque el comensal lo pide: la mesa pudo quedarse libre. */
  function reabrir() {
    setPidioAbrir(true)
    void cliente.resetQueries({ queryKey: claveAbrir })
  }

  /**
   * El servidor ya no admite este código. Se borra en el acto: seguir mandándolo
   * gastaría los intentos del grupo que está sentado ahora.
   */
  function rechazar(usado: string | null) {
    if (usado) {
      setPidioAbrir(false)
      // Fuera el resultado de la apertura anterior. No relanza nada: con un
      // código guardado la consulta está apagada.
      void cliente.resetQueries({ queryKey: claveAbrir })
      // Una respuesta rezagada no debe llevarse el código que ya lo sustituyó.
      setCodigo((actual) => (actual === usado ? '' : actual))
    }
    // Por si el restaurante acaba de activar el ajuste con la carta abierta.
    void cliente.invalidateQueries({ queryKey: ['menu-publico'] })
    void cliente.invalidateQueries({ queryKey: ['lote-publico'] })
  }

  // `code: null` es que el ajuste se apagó después de cargar la carta.
  const falta = requerido && !codigo && apertura.data?.code !== null

  const cerrada = falta && codigo === '' && !pidioAbrir

  return { falta, cerrada, apertura, reabrir, rechazar }
}
