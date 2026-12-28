import { createContext, useContext } from 'react'
import type { AdminPlataforma } from '../../api/tipos'

export type ContextoSesionPlataforma = {
  admin: AdminPlataforma | null
  cargando: boolean
  entrar: (token: string, admin: AdminPlataforma) => void
  salir: () => Promise<void>
}

export const ContextoPlataforma = createContext<ContextoSesionPlataforma | null>(null)

export function useSesionPlataforma() {
  const contexto = useContext(ContextoPlataforma)
  if (!contexto) throw new Error('useSesionPlataforma debe usarse dentro de <SesionPlataforma>.')
  return contexto
}
