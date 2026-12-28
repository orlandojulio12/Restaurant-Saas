import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SesionPlazoletaApi } from '../../api/tipos'
import {
  apiPlazoleta,
  borrarTokenPlazoleta,
  guardarTokenPlazoleta,
  leerTokenPlazoleta,
} from './clientePlazoleta'
import { ContextoPlazoleta } from './useSesionPlazoleta'

/** La sesión del administrador del lote, aparte de la del panel. */
export default function SesionPlazoleta({ children }: { children: ReactNode }) {
  const clienteQuery = useQueryClient()
  const [sesion, setSesion] = useState<SesionPlazoletaApi | null>(null)
  const [cargando, setCargando] = useState(() => leerTokenPlazoleta() !== null)

  // Al abrir se revalida el token guardado: puede haberse revocado.
  useEffect(() => {
    if (!leerTokenPlazoleta()) return

    apiPlazoleta
      .get<SesionPlazoletaApi>('/plazoleta/me')
      .then(({ data }) => setSesion(data))
      .catch(() => borrarTokenPlazoleta())
      .finally(() => setCargando(false))
  }, [])

  // Lo cacheado es de una plazoleta concreta: no puede pasar a la siguiente.
  const olvidar = useCallback(
    () => clienteQuery.removeQueries({ queryKey: ['plazoleta'] }),
    [clienteQuery],
  )

  const actualizar = useCallback((cambios: Partial<SesionPlazoletaApi['food_court']>) => {
    setSesion((s) => (s ? { ...s, food_court: { ...s.food_court, ...cambios } } : s))
  }, [])

  const valor = useMemo(
    () => ({
      sesion,
      cargando,
      actualizar,
      entrar: (token: string, nueva: SesionPlazoletaApi) => {
        olvidar()
        guardarTokenPlazoleta(token)
        setSesion(nueva)
      },
      salir: async () => {
        try {
          await apiPlazoleta.post('/plazoleta/logout')
        } catch {
          // Da igual si falla: lo importante es soltar la sesión local.
        }
        borrarTokenPlazoleta()
        olvidar()
        setSesion(null)
      },
    }),
    [sesion, cargando, actualizar, olvidar],
  )

  return <ContextoPlazoleta.Provider value={valor}>{children}</ContextoPlazoleta.Provider>
}
