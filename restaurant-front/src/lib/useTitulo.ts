import { useEffect } from 'react'

/**
 * El título de la pestaña y del resultado de búsqueda, por pantalla. La carta
 * del QR pasa `delLocal`: es del restaurante, así que no lleva «| Talva».
 */
export function useTitulo(titulo: string | undefined, delLocal = false) {
  useEffect(() => {
    if (titulo) document.title = delLocal ? titulo : `${titulo} | Talva`
  }, [titulo, delLocal])
}
