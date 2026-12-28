import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { AdminPlataforma } from '../../api/tipos'
import { plataforma, tokenPlataforma } from './clientePlataforma'
import { ContextoPlataforma } from './useSesionPlataforma'

/** La sesión del administrador de Talva, aparte de la del restaurante y la del lote. */
export default function SesionPlataforma({ children }: { children: ReactNode }) {
  const clienteQuery = useQueryClient()
  const [admin, setAdmin] = useState<AdminPlataforma | null>(null)
  const [cargando, setCargando] = useState(() => tokenPlataforma.leer() !== null)

  useEffect(() => {
    if (!tokenPlataforma.leer()) return

    plataforma
      .me()
      .then((d) => setAdmin(d.admin))
      .catch(() => tokenPlataforma.borrar())
      .finally(() => setCargando(false))
  }, [])

  const olvidar = useCallback(() => clienteQuery.removeQueries({ queryKey: ['plataforma'] }), [clienteQuery])

  const valor = useMemo(
    () => ({
      admin,
      cargando,
      entrar: (token: string, nuevo: AdminPlataforma) => {
        olvidar()
        tokenPlataforma.guardar(token)
        setAdmin(nuevo)
      },
      salir: async () => {
        try {
          await plataforma.logout()
        } catch {
          // Da igual si falla: lo importante es soltar la sesión local.
        }
        tokenPlataforma.borrar()
        olvidar()
        setAdmin(null)
      },
    }),
    [admin, cargando, olvidar],
  )

  return <ContextoPlataforma.Provider value={valor}>{children}</ContextoPlataforma.Provider>
}
