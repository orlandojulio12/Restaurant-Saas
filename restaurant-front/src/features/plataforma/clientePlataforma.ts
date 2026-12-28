import axios, { AxiosError } from 'axios'
import type {
  AdminPlataforma,
  CicloCobro,
  DetallePlazoleta,
  DetalleRestaurante,
  PagoDePlataforma,
  PaginaPlataforma,
  PlanDePlataforma,
  PlanPublico,
  PlazoletaDePlataforma,
  RestauranteDePlataforma,
  ResumenPlataforma,
  SolicitudDePlataforma,
} from '../../api/tipos'

/**
 * Cliente del panel de Talva. Tercera sesión, con su propio token: el de un
 * restaurante o el de un lote dan 403 aquí, y este da 403 allá.
 */
export const apiPlataforma = axios.create({
  baseURL: '/api',
  headers: { Accept: 'application/json' },
})

const CLAVE_TOKEN = 'rd_plataforma_token'

export const tokenPlataforma = {
  guardar: (t: string) => localStorage.setItem(CLAVE_TOKEN, t),
  leer: () => localStorage.getItem(CLAVE_TOKEN),
  borrar: () => localStorage.removeItem(CLAVE_TOKEN),
}

apiPlataforma.interceptors.request.use((config) => {
  const token = tokenPlataforma.leer()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

apiPlataforma.interceptors.response.use(
  (r) => r,
  (error: AxiosError) => {
    // En entrar, un 401 es una contraseña mal escrita, no una sesión caducada.
    if (error.response?.status === 401 && !window.location.pathname.startsWith('/plataforma/entrar')) {
      tokenPlataforma.borrar()
      window.location.assign('/plataforma/entrar?expirada=1')
    }
    return Promise.reject(error)
  },
)

export type FiltrosCuentas = { buscar?: string; estado?: '' | 'activos' | 'suspendidos'; plan?: string; page?: number }

export type DatosAprobar = { periods?: number; reference?: string; amount?: number; admin_note?: string }

export type DatosPlanManual = {
  plan: string
  billing_cycle?: CicloCobro
  periods?: number
  reference?: string
  amount?: number
}

const sinVacios = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null))

export const plataforma = {
  login: async (email: string, password: string) =>
    (await apiPlataforma.post<{ token: string; admin: AdminPlataforma }>('/auth/plataforma/login', { email, password })).data,
  me: async () => (await apiPlataforma.get<{ admin: AdminPlataforma }>('/plataforma/me')).data,
  logout: () => apiPlataforma.post('/plataforma/logout'),

  resumen: async () => (await apiPlataforma.get<ResumenPlataforma>('/plataforma/resumen')).data,

  restaurantes: async (f: FiltrosCuentas) =>
    (await apiPlataforma.get<PaginaPlataforma<RestauranteDePlataforma>>('/plataforma/restaurantes', { params: sinVacios(f) })).data,
  restaurante: async (id: number) =>
    (await apiPlataforma.get<DetalleRestaurante>(`/plataforma/restaurantes/${id}`)).data,
  planRestaurante: async (id: number, d: DatosPlanManual) =>
    (await apiPlataforma.post<DetalleRestaurante>(`/plataforma/restaurantes/${id}/plan`, sinVacios(d))).data,
  estadoRestaurante: async (id: number, activo: boolean) =>
    (await apiPlataforma.put<DetalleRestaurante>(`/plataforma/restaurantes/${id}/estado`, { is_active: activo })).data,

  plazoletas: async (f: FiltrosCuentas) =>
    (await apiPlataforma.get<PaginaPlataforma<PlazoletaDePlataforma>>('/plataforma/plazoletas', { params: sinVacios(f) })).data,
  plazoleta: async (id: number) =>
    (await apiPlataforma.get<DetallePlazoleta>(`/plataforma/plazoletas/${id}`)).data,
  planPlazoleta: async (id: number, d: DatosPlanManual) =>
    (await apiPlataforma.post<DetallePlazoleta>(`/plataforma/plazoletas/${id}/plan`, sinVacios(d))).data,
  estadoPlazoleta: async (id: number, activo: boolean) =>
    (await apiPlataforma.put<DetallePlazoleta>(`/plataforma/plazoletas/${id}/estado`, { is_active: activo })).data,

  solicitudes: async (estado: string, page = 1) =>
    (await apiPlataforma.get<PaginaPlataforma<SolicitudDePlataforma>>('/plataforma/solicitudes', { params: { estado, page } })).data,
  aprobar: async (id: number, d: DatosAprobar) =>
    (await apiPlataforma.post<SolicitudDePlataforma>(`/plataforma/solicitudes/${id}/aprobar`, sinVacios(d))).data,
  rechazar: async (id: number, nota: string) =>
    (await apiPlataforma.post<SolicitudDePlataforma>(`/plataforma/solicitudes/${id}/rechazar`, sinVacios({ admin_note: nota }))).data,

  planes: async () => (await apiPlataforma.get<PlanDePlataforma[]>('/plataforma/planes')).data,
  crearPlan: async (d: Partial<PlanPublico>) => (await apiPlataforma.post<PlanPublico>('/plataforma/planes', d)).data,
  editarPlan: async (id: number, d: Partial<PlanPublico>) =>
    (await apiPlataforma.put<PlanPublico>(`/plataforma/planes/${id}`, d)).data,

  pagos: async (page = 1) =>
    (await apiPlataforma.get<PaginaPlataforma<PagoDePlataforma>>('/plataforma/pagos', { params: { page } })).data,
}
