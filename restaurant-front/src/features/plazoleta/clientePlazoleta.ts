import axios, { AxiosError } from 'axios'
import type {
  EstadoDePlan,
  SolicitudPlan,
  LocalDePlazoleta,
  MesaDePlazoleta,
  Plazoleta,
} from '../../api/tipos'

/**
 * Cliente HTTP del administrador de la plazoleta.
 *
 * Instancia y token aparte de los del panel de un restaurante: cada token da 403
 * en las rutas del otro, y así una misma persona tiene las dos sesiones abiertas
 * sin que se pisen. Como allí, el inquilino sale del token y nunca se envía.
 */
export const apiPlazoleta = axios.create({
  baseURL: '/api',
  headers: { Accept: 'application/json' },
})

const CLAVE_TOKEN = 'rd_plazoleta_token'

export function guardarTokenPlazoleta(token: string) {
  localStorage.setItem(CLAVE_TOKEN, token)
}

export function leerTokenPlazoleta(): string | null {
  return localStorage.getItem(CLAVE_TOKEN)
}

export function borrarTokenPlazoleta() {
  localStorage.removeItem(CLAVE_TOKEN)
}

apiPlazoleta.interceptors.request.use((config) => {
  const token = leerTokenPlazoleta()

  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }

  return config
})

const RUTAS_DE_INVITADO = ['/plazoleta/entrar', '/plazoleta/registro']

apiPlazoleta.interceptors.response.use(
  (respuesta) => respuesta,
  (error: AxiosError) => {
    const enInvitado = RUTAS_DE_INVITADO.some((r) => window.location.pathname.startsWith(r))

    // En entrar, un 401 es una contraseña mal escrita, no una sesión caducada.
    if (error.response?.status === 401 && !enInvitado) {
      borrarTokenPlazoleta()
      window.location.assign('/plazoleta/entrar?expirada=1')
    }

    return Promise.reject(error)
  },
)

export type DatosPlazoleta = Pick<
  Plazoleta,
  'name' | 'table_code_required' | 'waiter_confirm' | 'staff_cross_orders'
> & {
  address: string
  brand_color: string
}

export type ImagenesPlazoleta = {
  logo: File | null
  cover: File | null
  remove_logo: boolean
  remove_cover: boolean
}

export const gestionPlazoleta = {
  leer: async () => (await apiPlazoleta.get<Plazoleta>('/plazoleta')).data,

  guardar: async (datos: DatosPlazoleta, imagenes: ImagenesPlazoleta) => {
    // Siempre multipart: PHP no lo parsea en PUT, así que va por POST + _method.
    // Las imágenes solo viajan como archivo; nunca como logo_url o cover_url.
    const cuerpo = new FormData()
    cuerpo.append('_method', 'PUT')

    for (const [clave, valor] of Object.entries({ ...datos, ...imagenes })) {
      if (valor === null) continue

      if (typeof valor === 'boolean') cuerpo.append(clave, valor ? '1' : '0')
      else cuerpo.append(clave, valor)
    }

    return (await apiPlazoleta.post<Plazoleta>('/plazoleta', cuerpo)).data
  },

  cambiarCodigo: async () =>
    (await apiPlazoleta.post<{ join_code: string }>('/plazoleta/codigo')).data,

  locales: async () => (await apiPlazoleta.get<LocalDePlazoleta[]>('/plazoleta/locales')).data,

  sacarLocal: async (id: number) => apiPlazoleta.delete(`/plazoleta/locales/${id}`),

  mesas: async () => (await apiPlazoleta.get<MesaDePlazoleta[]>('/plazoleta/mesas')).data,

  guardarMesa: async (datos: { number: string; capacity: number }, id?: number) =>
    id
      ? (await apiPlazoleta.put<MesaDePlazoleta>(`/plazoleta/mesas/${id}`, datos)).data
      : (await apiPlazoleta.post<MesaDePlazoleta>('/plazoleta/mesas', datos)).data,

  borrarMesa: async (id: number) => apiPlazoleta.delete(`/plazoleta/mesas/${id}`),
}

/** El plan del lote, aparte del de cada local. */
export const planPlazoleta = {
  leer: async () => (await apiPlazoleta.get<EstadoDePlan>('/plazoleta/plan')).data,

  solicitar: async (datos: { plan: string; billing_cycle: 'monthly' | 'yearly'; message?: string }) =>
    (await apiPlazoleta.post<SolicitudPlan>('/plazoleta/plan-requests', datos)).data,

  cancelar: async (id: number) => (await apiPlazoleta.delete(`/plazoleta/plan-requests/${id}`)).data,
}
