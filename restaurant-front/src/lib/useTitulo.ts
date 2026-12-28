import { useEffect } from 'react'

/** El título de la pestaña y del resultado de búsqueda, por pantalla. */
export function useTitulo(titulo: string | undefined) {
  useEffect(() => {
    if (titulo) document.title = `${titulo} | Restaurante Dinámico`
  }, [titulo])
}
