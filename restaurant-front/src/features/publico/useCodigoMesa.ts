import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AbrirMesaPub } from '../../api/tipos'
import { publico } from './clientePublico'

/**
 * El código de la mesa: quien escanea primero la abre y lo recibe; los demás lo
 * escriben.
 *
 * El código guardado lo pone el llamador (`useRecordado`), así que recargar no
 * lo vuelve a pedir.
 */
export function useCodigoMesa({
  slug,
  codigoMesa,
  requerido,
  codigo,
  setCodigo,
  alPerder,
}: {
  slug: string | undefined
  codigoMesa: string
  /** Hay una mesa reconocida y el restaurante pide código. */
  requerido: boolean
  codigo: string | null
  setCodigo: React.Dispatch<React.SetStateAction<string | null>>
  alPerder: () => void
}) {
  const cliente = useQueryClient()
  const claveAbrir = ['abrir-mesa', slug, codigoMesa]

  // Es un POST, pero va como consulta para que salga una sola vez: un efecto
  // lanzado dos veces se respondería a sí mismo "esta mesa ya está abierta".
  const apertura = useQuery({
    queryKey: claveAbrir,
    queryFn: async () => {
      const { data } = await publico.post<AbrirMesaPub>(`/menu/${slug}/mesa/${codigoMesa}/abrir`)
      if (data.code) setCodigo(data.code)
      return data
    },
    enabled: requerido && !codigo,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  /** Volver a probar a abrir: la mesa pudo quedarse libre. */
  function reabrir() {
    void cliente.resetQueries({ queryKey: claveAbrir })
  }

  /**
   * El servidor ya no admite este código. Se borra en el acto: seguir mandándolo
   * gastaría los intentos del grupo que está sentado ahora.
   */
  function rechazar(usado: string | null) {
    reabrir()
    // Una respuesta rezagada no debe llevarse el código que ya lo sustituyó.
    setCodigo((actual) => (actual === usado ? null : actual))
    // Por si el restaurante acaba de activar el ajuste con la carta abierta.
    void cliente.invalidateQueries({ queryKey: ['menu-publico', slug] })
    alPerder()
  }

  // `code: null` es que el ajuste se apagó después de cargar la carta.
  const falta = requerido && !codigo && apertura.data?.code !== null

  return { falta, apertura, reabrir, rechazar }
}
