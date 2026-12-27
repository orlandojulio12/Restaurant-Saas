import { createContext, useContext } from 'react'
import type { SesionPlazoletaApi } from '../../api/tipos'

export type ContextoSesionPlazoleta = {
  sesion: SesionPlazoletaApi | null
  cargando: boolean
  entrar: (token: string, sesion: SesionPlazoletaApi) => void
  salir: () => Promise<void>
  /** Para que un cambio de nombre o de código se vea sin volver a entrar. */
  actualizar: (cambios: Partial<SesionPlazoletaApi['food_court']>) => void
}

export const ContextoPlazoleta = createContext<ContextoSesionPlazoleta | null>(null)

export function useSesionPlazoleta() {
  const contexto = useContext(ContextoPlazoleta)

  if (!contexto) {
    throw new Error('useSesionPlazoleta debe usarse dentro de <SesionPlazoleta>.')
  }

  return contexto
}
