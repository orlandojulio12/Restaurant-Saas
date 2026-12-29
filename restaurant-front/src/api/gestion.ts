import { api } from './client'
import type {
  BorradorCarta,
  UsoCartaFoto,
  EstadoDePlan,
  SolicitudPlan,
  Mesa,
  Zona,
  Categoria,
  GrupoAdicionales,
  Paginado,
  Producto,
} from './tipos'

/** Carta desde foto: leer devuelve un borrador; guardar crea lo revisado. */
export const gestionCartaFoto = {
  uso: async () => (await api.get<UsoCartaFoto>('/menu-import')).data,

  leer: async (foto: Blob) => {
    const cuerpo = new FormData()
    cuerpo.append('photo', foto, 'carta.jpg')

    // Claude tarda: una carta larga puede pasar del minuto.
    return (
      await api.post<{ categories: BorradorCarta; usage: UsoCartaFoto }>('/menu-import/read', cuerpo, {
        timeout: 180_000,
      })
    ).data
  },

  guardar: async (categorias: { name: string; products: { name: string; description: string | null; price: number }[] }[]) =>
    (
      await api.post<{ categories_created: number; products_created: number }>('/menu-import', {
        categories: categorias,
      })
    ).data,
}

/** Menú: categorías, productos y grupos de adicionales. */
export const gestionMenu = {
  categorias: async () => (await api.get<Categoria[]>('/categories')).data,

  crearCategoria: async (datos: Partial<Categoria>) =>
    (await api.post<Categoria>('/categories', datos)).data,

  editarCategoria: async (id: number, datos: Partial<Categoria>) =>
    (await api.put<Categoria>(`/categories/${id}`, datos)).data,

  borrarCategoria: async (id: number) => api.delete(`/categories/${id}`),

  productos: async () => (await api.get<Producto[]>('/products')).data,

  /**
   * Crear y editar comparten forma porque la imagen obliga a multipart, y
   * Laravel no lee multipart en PUT: se envía POST con _method=PUT.
   */
  guardarProducto: async (datos: DatosProducto, id?: number) => {
    const cuerpo = new FormData()

    cuerpo.append('category_id', String(datos.category_id))
    cuerpo.append('name', datos.name)
    cuerpo.append('price', String(datos.price))
    cuerpo.append('cost', String(datos.cost ?? 0))
    cuerpo.append('preparation_time', String(datos.preparation_time ?? 0))
    cuerpo.append('is_available', datos.is_available ? '1' : '0')
    cuerpo.append('is_suggested', datos.is_suggested ? '1' : '0')

    if (datos.description) cuerpo.append('description', datos.description)
    if (datos.imagen) cuerpo.append('image', datos.imagen)

    // Un array vacío también debe viajar: significa "sin grupos".
    for (const grupoId of datos.additional_group_ids ?? []) {
      cuerpo.append('additional_group_ids[]', String(grupoId))
    }
    if ((datos.additional_group_ids ?? []).length === 0) {
      cuerpo.append('additional_group_ids', '')
    }

    if (id) cuerpo.append('_method', 'PUT')

    const url = id ? `/products/${id}` : '/products'

    return (await api.post<Producto>(url, cuerpo)).data
  },

  borrarProducto: async (id: number) => api.delete(`/products/${id}`),

  grupos: async () => (await api.get<GrupoAdicionales[]>('/additional-groups')).data,

  guardarGrupo: async (datos: DatosGrupo, id?: number) => {
    const url = id ? `/additional-groups/${id}` : '/additional-groups'
    const peticion = id ? api.put : api.post

    return (await peticion<GrupoAdicionales>(url, datos)).data
  },

  borrarGrupo: async (id: number) => api.delete(`/additional-groups/${id}`),
}

export type DatosProducto = {
  category_id: number
  name: string
  price: number | string
  cost?: number | string
  description?: string | null
  preparation_time?: number
  is_available: boolean
  /** Se ofrece en el carrito de la carta («¿Algo más?»). */
  is_suggested?: boolean
  additional_group_ids?: number[]
  imagen?: File | null
}

export type DatosGrupo = {
  name: string
  selection_type: 'single' | 'multiple'
  is_required: boolean
  additionals: {
    id?: number
    name: string
    extra_price: number | string
    is_available: boolean
  }[]
}

/** Inventario: ingredientes, movimientos y recetas. */
export type Ingrediente = {
  id: number
  name: string
  unit: string
  stock: string
  min_stock: string
  cost_per_unit: string
  is_active: boolean
  low_stock: boolean
}

export type Movimiento = {
  id: number
  type: 'in' | 'out' | 'adjustment' | 'waste'
  quantity: string
  stock_before: string
  stock_after: string
  unit_cost: string
  reason: string | null
  order_id: number | null
  created_at: string
  ingredient?: { id: number; name: string; unit: string }
  user?: { id: number; name: string } | null
}

export type LineaReceta = {
  ingredient_id: number
  name: string
  unit: string
  quantity: number
  cost_per_unit: number
  line_cost: number
  current_stock: number
}

/** Lotes que vencen pronto o ya vencieron, con lo que queda de cada uno. */
export type Vencimientos = {
  days: number
  batches: {
    id: number
    ingredient_id: number
    name: string
    unit: string
    remaining: number
    expires_on: string
    /** Negativo: venció hace tantos días. */
    days_left: number
    value: number
  }[]
  expired: number
  total_value: number
}

/** Margen de cada plato con receta contra el costo actual de sus ingredientes. */
export type Margenes = {
  /** % del precio que pueden llevarse los ingredientes (`food_cost_target`). */
  target: number
  red_count: number
  products: {
    product_id: number
    name: string
    price: number
    cost: number
    margin: number
    /** % del precio que se va en ingredientes; null si el precio es 0. */
    food_cost: number | null
    is_red: boolean
    /** El precio que lo devolvería al objetivo; null si ya está dentro. */
    suggested_price: number | null
  }[]
}

/** La lista de compras: lo que falta para cubrir `days` días sin bajar del mínimo. */
export type ComprasSugeridas = {
  days: number
  /** Días de historia de los que sale el consumo. */
  history: number
  items: {
    ingredient_id: number
    name: string
    unit: string
    stock: number
    min_stock: number
    daily_use: number
    /** Null si no hay consumo registrado: no se sabe cuánto dura. */
    days_left: number | null
    suggested: number
    cost: number
  }[]
  total_cost: number
}

/** Lo que se perdió en merma este mes, en la zona del restaurante. */
export type ResumenMerma = {
  month_cost: number
  month_count: number
  by_reason: { reason: string; cost: number }[]
}

export type Receta = {
  product_id: number
  product_name: string
  ingredients: LineaReceta[]
  calculated_cost: number
  registered_cost: number
  cost_difference: number
}

export const gestionInventario = {
  ingredientes: async () => (await api.get<Ingrediente[]>('/ingredients')).data,

  guardarIngrediente: async (datos: Record<string, unknown>, id?: number) => {
    const url = id ? `/ingredients/${id}` : '/ingredients'
    const peticion = id ? api.put : api.post

    return (await peticion<Ingrediente>(url, datos)).data
  },

  borrarIngrediente: async (id: number) => api.delete(`/ingredients/${id}`),

  movimiento: async (
    ingredienteId: number,
    datos: {
      type: 'in' | 'out' | 'adjustment' | 'waste'
      quantity?: number
      new_stock?: number
      reason?: string
      unit_cost?: number
      /** Solo en entradas: abre un lote que rota FEFO. */
      expires_on?: string
    },
  ) => (await api.post(`/ingredients/${ingredienteId}/movement`, datos)).data,

  vencimientos: async (dias = 3) =>
    (await api.get<Vencimientos>('/inventory/expiring', { params: { days: dias } })).data,

  tirarLote: async (loteId: number) => (await api.post(`/inventory/batches/${loteId}/discard`)).data,

  movimientos: async (params: { ingredient_id?: number; type?: string } = {}) =>
    (await api.get<Paginado<Movimiento>>('/inventory/movements', { params })).data,

  /** Merma de un plato entero: descuenta su receta × platos. */
  mermaPlato: async (productoId: number, datos: { quantity: number; reason: string }) =>
    (await api.post<{ cost: number }>(`/products/${productoId}/waste`, datos)).data,

  comprasSugeridas: async (dias: number) =>
    (await api.get<ComprasSugeridas>('/inventory/purchases', { params: { days: dias } })).data,

  margenes: async () => (await api.get<Margenes>('/inventory/margins')).data,

  mermaDelMes: async () => (await api.get<ResumenMerma>('/inventory/waste')).data,

  alertas: async () =>
    (await api.get<{ data: Ingrediente[]; count: number }>('/inventory/alerts')).data,

  receta: async (productoId: number) =>
    (await api.get<Receta>(`/products/${productoId}/ingredients`)).data,

  guardarReceta: async (
    productoId: number,
    ingredientes: { ingredient_id: number; quantity: number }[],
  ) => (await api.put<Receta>(`/products/${productoId}/ingredients`, { ingredients: ingredientes })).data,
}

// ── Ajustes del restaurante ────────────────────────────────────────────────

export type Ajustes = {
  restaurant: {
    id: number
    name: string
    slug: string
    phone: string | null
    whatsapp_number: string | null
    address: string | null
    city: string | null
    country: string | null
    logo_url: string | null
    /** Marca de la carta del QR. Hex del que se deriva su paleta. */
    brand_color: string | null
    cover_url: string | null
    currency: string
    timezone: string
  }
  plan: {
    name: string
    display_name: string
    has_whatsapp: boolean
    has_inventory: boolean
    has_reports: boolean
    has_financials: boolean
    has_menu_import: boolean
  }
  settings: {
    mode: string
    tax_percent: number
    print_kitchen: boolean
    notify_sound: boolean
    qr_confirm: boolean
    qr_table_code: boolean
    /** Propina que sugiere la caja, en %. 0 = no se sugiere. */
    tip_percent: number
    /** % del precio que pueden llevarse los ingredientes antes de salir en rojo. */
    food_cost_target: number
    /** Minutos de espera a partir de los cuales la cocina se da por saturada. */
    kitchen_alert_minutes: number
    /** Menú exprés: la carta esconde los platos de más de `express_max_minutes`. */
    express_mode: boolean
    express_max_minutes: number
  }
}

export type Usuario = {
  id: number
  name: string
  email: string
  role: 'admin' | 'waiter' | 'kitchen' | 'cashier'
  is_active: boolean
  last_login_at: string | null
}

export const gestionAjustes = {
  leer: async () => (await api.get<Ajustes>('/settings')).data,

  guardar: async (
    datos: Record<string, unknown>,
    archivos: { logo?: File | null; cover?: File | null } = {},
  ) => {
    const adjuntos = Object.entries(archivos).filter((par): par is [string, File] => Boolean(par[1]))

    if (adjuntos.length === 0) {
      return (await api.put<Ajustes>('/settings', datos)).data
    }

    // Con archivo hay que ir por POST + _method: PHP no parsea multipart en PUT.
    const cuerpo = new FormData()
    cuerpo.append('_method', 'PUT')

    for (const [campo, archivo] of adjuntos) {
      cuerpo.append(campo, archivo)
    }

    for (const [clave, valor] of Object.entries(datos)) {
      if (valor === null || valor === undefined) continue

      if (clave === 'settings' && typeof valor === 'object') {
        for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
          cuerpo.append(`settings[${k}]`, typeof v === 'boolean' ? (v ? '1' : '0') : String(v))
        }
        continue
      }

      cuerpo.append(clave, String(valor))
    }

    return (await api.post<Ajustes>('/settings', cuerpo)).data
  },

  zonas: async () => (await api.get<Zona[]>('/zones')).data,

  guardarZona: async (datos: { name: string; sort_order?: number }, id?: number) =>
    id
      ? (await api.put<Zona>(`/zones/${id}`, datos)).data
      : (await api.post<Zona>('/zones', datos)).data,

  borrarZona: async (id: number, forzar = false) =>
    api.delete(`/zones/${id}`, { params: forzar ? { force: true } : {} }),

  mesas: async () => (await api.get<Mesa[]>('/tables')).data,

  guardarMesa: async (
    datos: { number: string; capacity?: number; zone_id?: number | null; status?: string },
    id?: number,
  ) =>
    id
      ? (await api.put<Mesa>(`/tables/${id}`, datos)).data
      : (await api.post<Mesa>('/tables', datos)).data,

  borrarMesa: async (id: number) => api.delete(`/tables/${id}`),

  usuarios: async () => (await api.get<Usuario[]>('/users')).data,

  guardarUsuario: async (datos: Record<string, unknown>, id?: number) =>
    id
      ? (await api.put<Usuario>(`/users/${id}`, datos)).data
      : (await api.post<Usuario>('/users', datos)).data,

  borrarUsuario: async (id: number) => api.delete(`/users/${id}`),
}

/** Sala: lo que se hace sobre una mesa desde el plano. */
export const gestionSala = {
  atender: async (id: number) => (await api.post<Mesa>(`/tables/${id}/atender`)).data,

  reiniciarCodigo: async (id: number) =>
    (await api.post<Mesa>(`/tables/${id}/reiniciar-codigo`)).data,
}

/** El plan del restaurante. Solo admin: el backend da 403 a los demás. */
export const gestionPlan = {
  leer: async () => (await api.get<EstadoDePlan>('/subscription')).data,

  solicitar: async (datos: { plan: string; billing_cycle: 'monthly' | 'yearly'; message?: string }) =>
    (await api.post<SolicitudPlan>('/plan-requests', datos)).data,

  cancelar: async (id: number) => (await api.delete(`/plan-requests/${id}`)).data,
}

/* ---------------- Caja ---------------- */

/** El turno abierto. Sin dinero a propósito: el cierre es ciego. */
export type TurnoAbierto = {
  id: number
  started_at: string
  opening_cash: number
  opened_by: string | null
  payments: number
}

export type CierreCaja = {
  id: number
  started_at: string
  ended_at: string | null
  opened_by: string | null
  closed_by: string | null
  opening_cash: number
  counted_cash: number
  expected_cash: number
  /** Contado − esperado: negativo es faltante. */
  difference: number
  totals: Record<string, { count: number; amount: number; tips: number }>
  notes: string | null
}

export const gestionCaja = {
  actual: async () => (await api.get<{ shift: TurnoAbierto | null }>('/shifts/current')).data.shift,
  abrir: async (base: number) => (await api.post<{ id: number }>('/shifts', { opening_cash: base })).data,
  cerrar: async (id: number, contado: number, notas?: string) =>
    (await api.post<CierreCaja>(`/shifts/${id}/close`, { counted_cash: contado, notes: notas || undefined })).data,
  historial: async () => (await api.get<CierreCaja[]>('/shifts')).data,
}

/* ---------------- Carga de la cocina ---------------- */

export type CargaCocina = {
  level: 'normal' | 'cargada' | 'saturada'
  threshold: number
  queue: number
  preparing: number
  oldest_minutes: number | null
  avg_ready_minutes: number | null
  ready_last_hour: number
  express: boolean
  express_max_minutes: number
}

export const cargaCocina = {
  leer: async () => (await api.get<CargaCocina>('/kitchen/load')).data,
}
