import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { AxiosError } from 'axios'
import { useQueryClient } from '@tanstack/react-query'
import { api, borrarToken, guardarToken, leerToken } from '../../api/client'
import { olvidarCache } from '../../lib/persistencia'
import type { Restaurante, Rol, Usuario } from '../../api/tipos'
import { configurarZona } from '../../lib/formato'

type Sesion = {
  usuario: Usuario
  restaurante: Restaurante
}

type ContextoSesion = {
  sesion: Sesion | null
  cargando: boolean
  entrar: (token: string, sesion: Sesion) => void
  salir: () => Promise<void>
  /** ¿El rol actual está entre los permitidos? */
  puede: (roles: Rol[]) => boolean
  /** ¿El plan incluye este módulo? */
  tienePlan: (modulo: 'whatsapp' | 'inventory' | 'reports' | 'financials' | 'menu_import') => boolean
}

const Contexto = createContext<ContextoSesion | null>(null)

/**
 * La última sesión validada, para abrir el panel sin señal. Sin ella, un
 * mesero que recarga con el internet caído quedaría fuera justo cuando más
 * necesita la sala. El servidor sigue mandando: con conexión se revalida y un
 * 401 la borra.
 */
const CLAVE_SESION = 'rd_sesion'

function recordarSesion(sesion: Sesion) {
  localStorage.setItem(CLAVE_SESION, JSON.stringify(sesion))
}

function sesionRecordada(): Sesion | null {
  try {
    const guardada = localStorage.getItem(CLAVE_SESION)
    return guardada ? (JSON.parse(guardada) as Sesion) : null
  } catch {
    return null
  }
}

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(null)
  const [cargando, setCargando] = useState(true)
  const clienteQuery = useQueryClient()

  // Al abrir la app se revalida el token guardado: puede haberse revocado
  // desde el panel (al desactivar al usuario) sin que este navegador lo sepa.
  useEffect(() => {
    const token = leerToken()

    if (!token) {
      setCargando(false)
      return
    }

    api
      .get('/auth/me')
      .then(({ data }) => {
        const nueva = { usuario: data.user, restaurante: data.restaurant }
        configurarZona(data.restaurant?.timezone)
        recordarSesion(nueva)
        setSesion(nueva)
      })
      .catch((e) => {
        // Sin respuesta no es una sesión inválida: se abre con la recordada.
        const sinRespuesta = e instanceof AxiosError && (!e.response || e.response.status >= 502)
        const recordada = sinRespuesta ? sesionRecordada() : null

        if (recordada) {
          configurarZona(recordada.restaurante.timezone)
          setSesion(recordada)
          return
        }

        borrarToken()
        localStorage.removeItem(CLAVE_SESION)
      })
      .finally(() => setCargando(false))
  }, [])

  const valor = useMemo<ContextoSesion>(
    () => ({
      sesion,
      cargando,
      entrar: (token, nueva) => {
        // Otra persona en el mismo móvil: lo guardado del anterior no es suyo.
        const anterior = sesionRecordada()
        if (anterior && anterior.usuario.id !== nueva.usuario.id) {
          clienteQuery.clear()
          olvidarCache()
        }
        guardarToken(token)
        recordarSesion(nueva)
        configurarZona(nueva.restaurante.timezone)
        setSesion(nueva)
      },
      salir: async () => {
        try {
          await api.post('/auth/logout')
        } catch {
          // Da igual si falla: lo importante es soltar la sesión local.
        }
        borrarToken()
        localStorage.removeItem(CLAVE_SESION)
        // Lo guardado en el móvil es de este restaurante: quien entre después
        // no debe ver sus mesas ni heredar sus pedidos en cola.
        clienteQuery.clear()
        olvidarCache()
        setSesion(null)
      },
      puede: (roles) => (sesion ? roles.includes(sesion.usuario.role) : false),
      tienePlan: (modulo) => {
        const plan = sesion?.restaurante.plan
        if (!plan) return false

        return {
          whatsapp: plan.has_whatsapp,
          inventory: plan.has_inventory,
          reports: plan.has_reports,
          financials: plan.has_financials,
          // Una sesión guardada antes de que existiera la función no lo trae.
          menu_import: plan.has_menu_import ?? false,
        }[modulo]
      },
    }),
    [sesion, cargando, clienteQuery],
  )

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useSesion() {
  const contexto = useContext(Contexto)

  if (!contexto) {
    throw new Error('useSesion debe usarse dentro de <ProveedorSesion>.')
  }

  return contexto
}
