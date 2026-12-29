/** Tipos que refleja la API. Espejo de los Resources y enums del backend. */

export type Rol = 'admin' | 'waiter' | 'kitchen' | 'cashier'

export type EstadoPedido =
  /** Lo armó el comensal desde el QR y espera que el mesero lo confirme. */
  | 'proposed'
  | 'pending'
  | 'preparing'
  | 'ready'
  | 'on_the_way'
  | 'delivered'
  | 'closed'
  | 'cancelled'

export type TipoPedido =
  | 'dine_in'
  | 'delivery'
  | 'counter'
  /**
   * Lo que la mesa se lleva. Conserva su `table_id` y entra en la misma cuenta
   * que el resto: no es una venta de mostrador, solo cambia cómo se empaca.
   */
  | 'takeaway'

/** Lo único que un comensal puede elegir desde el QR de su mesa. */
export type TipoPedidoQr = Extract<TipoPedido, 'dine_in' | 'takeaway'>

export type EstadoMesa = 'available' | 'occupied' | 'reserved' | 'disabled'

/** Lo que la mesa está pidiendo desde el móvil: el mesero o la cuenta. */
export type TipoAviso = 'waiter' | 'bill'

/** Respuesta de POST /menu/{slug}/mesa/{qr}/abrir. */
export type AbrirMesaPub = {
  /** Null si el restaurante no pide código de mesa. */
  code: string | null
}

/** Respuesta de POST /menu/{slug}/mesa/{qr}/llamar. */
export type LlamarMesaPub = {
  /** El aviso que queda pendiente, que puede no ser el pedido: la cuenta no se pisa. */
  call_type: TipoAviso
  called_at: string
}

/**
 * Cuerpo de los errores del código de mesa (409, 403 y 429, en ese orden).
 * El límite de peticiones de Laravel también da 429, pero sin `error`.
 */
export type ErrorMesaPub =
  | { error: 'mesa_abierta'; message: string }
  | { error: 'codigo_mesa'; message: string }
  | { error: 'codigo_bloqueado'; message: string; retry_after: number }

export type MetodoPago =
  | 'cash'
  | 'card'
  | 'nequi'
  | 'daviplata'
  | 'bancolombia'
  | 'transfer'
  | 'other'

export type Plan = {
  name: string
  display_name: string
  has_whatsapp: boolean
  has_inventory: boolean
  has_reports: boolean
  has_financials: boolean
  has_menu_import: boolean
}

export type Usuario = {
  id: number
  name: string
  email: string
  role: Rol
  avatar_url: string | null
  last_login_at: string | null
}

export type Restaurante = {
  id: number
  name: string
  slug: string
  currency: string
  timezone: string
  logo_url: string | null
  /** Hex del que la carta pública deriva su paleta. Null = paleta por defecto. */
  brand_color: string | null
  cover_url: string | null
  /** La plazoleta a la que pertenece el local. Null en un restaurante suelto. */
  food_court: { id: number; name: string; slug: string } | null
  plan: Plan
}

export type Sesion = {
  token: string
  user: Usuario
  restaurant: Restaurante
}

export type Categoria = {
  id: number
  name: string
  description: string | null
  image_url: string | null
  sort_order: number
  is_active: boolean
  products_count?: number
}

export type Adicional = {
  id: number
  name: string
  extra_price: number
  is_available: boolean
}

export type GrupoAdicionales = {
  id: number
  name: string
  selection_type: 'single' | 'multiple'
  is_required: boolean
  additionals: Adicional[]
}

export type Producto = {
  id: number
  category_id: number
  name: string
  description: string | null
  image_url: string | null
  price: string
  cost: string
  preparation_time: number
  is_available: boolean
  /** Se ofrece en el carrito de la carta («¿Algo más?»). */
  is_suggested: boolean
  sort_order: number
  additional_groups?: GrupoAdicionales[]
}

export type Zona = {
  id: number
  name: string
  sort_order: number
  tables_count?: number
}

export type Mesa = {
  id: number
  /** Mesa compartida de la plazoleta. */
  shared?: boolean
  number: string
  capacity: number
  qr_code: string
  status: EstadoMesa
  /** El código de 4 cifras en vigor, para dictárselo a quien llegue. */
  session_code: string | null
  /** Aviso sin atender. */
  call_type: TipoAviso | null
  called_at: string | null
  /** Solo viene si el backend cargó la relación. */
  zone?: { id: number; name: string } | null
  /**
   * El pedido de la mesa que reclama atención: una propuesta sin confirmar si
   * la hay, y si no el más viejo. No es "el" pedido de la mesa — con el QR
   * cada comensal abre el suyo, así que para el dinero está `active_total`.
   */
  active_order?: {
    id: number
    status: EstadoPedido
    total: string
    items_count: number
    elapsed_min: number | null
  } | null
  /** Cuántos pedidos abiertos tiene la mesa en total. */
  active_orders_count?: number
  /** Lo que debe la mesa entera, sumando todos sus pedidos abiertos. */
  active_total?: string
}

export type AdicionalDeLinea = {
  id: number
  additional_id: number
  additional_name: string
  extra_price: string
}

export type LineaPedido = {
  id: number
  product_id: number
  product_name: string
  unit_price: string
  quantity: number
  subtotal: string
  notes: string | null
  status: 'pending' | 'preparing' | 'ready' | 'delivered' | 'cancelled'
  additionals?: AdicionalDeLinea[]
  /** Plato compartido: entre cuántos se dividió. */
  shared_parts: number | null
  /** La parte de otro comensal (cantidad 0, solo dinero). */
  is_share: boolean
}

export type Pedido = {
  id: number
  restaurant_id: number
  type: TipoPedido
  status: EstadoPedido
  delivery_address: string | null
  delivery_notes: string | null
  notes: string | null
  /** Quién pidió. Solo lo traen los pedidos que entran por el QR. */
  diner_name: string | null
  subtotal: string
  tax_amount: string
  discount_amount: string
  total: string
  created_at: string
  confirmed_at: string | null
  preparing_at: string | null
  ready_at: string | null
  delivered_at: string | null
  closed_at: string | null
  items: LineaPedido[]
  /* Estas relaciones solo llegan si el endpoint las cargó. */
  table?: { id: number; number: string; zone: string | null } | null
  customer?: { id: number; name: string | null; phone: string | null } | null
  user?: { id: number; name: string; role: Rol } | null
  payment?: { id: number; method: MetodoPago; amount: string; status: string } | null
}

/**
 * Paginación de Laravel. Hay dos formas según cómo responda el endpoint:
 * los que devuelven un Resource envuelven los contadores en `meta`, y los que
 * paginan el modelo directo los ponen en la raíz.
 */
export type Contadores = {
  current_page: number
  last_page: number
  per_page: number
  total: number
}

/** Colección de Resources: /orders. */
export type PaginadoResource<T> = {
  data: T[]
  meta: Contadores
}

/** Paginación directa del modelo: /inventory/movements. */
export type Paginado<T> = { data: T[] } & Contadores

// ── Plazoleta: el panel del administrador del lote ──────────────────────────

/** GET y PUT /plazoleta. */
export type Plazoleta = {
  id: number
  name: string
  slug: string
  /** El código con el que un local se registra dentro del lote. */
  join_code: string
  currency: string
  timezone: string
  logo_url: string | null
  brand_color: string | null
  cover_url: string | null
  address: string | null
  city: string | null
  country: string
  table_code_required: boolean
  waiter_confirm: boolean
  staff_cross_orders: boolean
}

export type AdminPlazoleta = {
  id: number
  name: string
  email: string
}

/** Respuesta de /plazoleta/me; el registro y el login traen además `token`. */
export type SesionPlazoletaApi = {
  admin: AdminPlazoleta
  food_court: Pick<
    Plazoleta,
    'id' | 'name' | 'slug' | 'join_code' | 'currency' | 'timezone' | 'logo_url'
  >
}

/** GET /plazoleta/locales: lo único que el lote ve de cada local. */
export type LocalDePlazoleta = {
  id: number
  name: string
  slug: string
  logo_url: string | null
  brand_color: string | null
  is_active: boolean
  created_at: string
}

/** Mesa compartida: sin zonas, pedidos ni totales, que son de cada local. */
export type MesaDePlazoleta = {
  id: number
  number: string
  capacity: number
  status: EstadoMesa
  qr_code: string
}

// ── Planes y solicitudes ─────────────────────────────────────────────────────
// Espejo de `Plan::toPublicArray()`, `SubscriptionController::show`,
// `Plazoleta\PlanController::show` y `PlanRequestService::presentar`.

export type AudienciaPlan = 'restaurant' | 'food_court'
export type CicloCobro = 'monthly' | 'yearly'
export type EstadoSolicitud = 'pending' | 'approved' | 'rejected' | 'cancelled'

export type PlanPublico = {
  id: number
  name: string
  audience: AudienciaPlan
  display_name: string
  price_monthly: number
  price_yearly: number
  /** 0 = sin límite, en todos los max_*. */
  max_tables: number
  max_products: number
  max_daily_orders: number
  max_locals: number
  max_shared_tables: number
  has_whatsapp: boolean
  has_inventory: boolean
  has_reports: boolean
  has_financials: boolean
  has_menu_import: boolean
  is_active: boolean
}

export type SolicitudPlan = {
  id: number
  plan: string | null
  plan_name: string | null
  billing_cycle: CicloCobro
  status: EstadoSolicitud
  message: string | null
  requested_by: string | null
  admin_note: string | null
  created_at: string | null
  resolved_at: string | null
}

export type PagoDePlan = {
  plan: string | null
  status: string
  /** La prueba gratis de 14 días: importe cero, no es un pago. */
  is_trial: boolean
  cycle: CicloCobro
  from: string
  to: string
  reference: string | null
  amount: number | null
}

export type UsoDeCupo = { used: number; limit: number }

/** Lo que ve el cliente (restaurante o lote) en su apartado de plan. */
export type EstadoDePlan = {
  plan: PlanPublico | null
  subscription: {
    status: string
    /** Probando Pro gratis: `is_paid` es false aunque haya suscripción. */
    is_trial: boolean
    billing_cycle: CicloCobro
    started_at: string
    expires_at: string
    days_left: number
  } | null
  is_paid: boolean
  usage: Record<string, UsoDeCupo>
  available: PlanPublico[]
  requests: SolicitudPlan[]
  history: PagoDePlan[]
}

// ── Plataforma (super admin de Talva) ────────────────────────────────────────
// Espejo de `Api\Plataforma\*Controller`. Paginación propia: `{ data, meta }`.

export type AdminPlataforma = { id: number; name: string; email: string }

export type PaginaPlataforma<T> = {
  data: T[]
  meta: { current_page: number; last_page: number; total: number }
}

export type ResumenPlataforma = {
  restaurants: { total: number; suspended: number; trial: number; paid: number; new_30d: number }
  food_courts: { total: number; suspended: number; paid: number }
  pending_requests: number
  /** Lo registrado como pagado desde el día 1 del mes. */
  income_month: number
  /** Lo que entra al mes con las suscripciones vigentes (las anuales, /12). */
  recurring_month: number
  by_plan: { name: string; display_name: string; audience: AudienciaPlan; count: number }[]
  expiring: { type: AudienciaPlan; id: number; name: string; plan_name: string; expires_at: string }[]
}

type CuentaBase = {
  id: number
  name: string
  slug: string
  city: string | null
  logo_url: string | null
  is_active: boolean
  created_at: string | null
  plan: string | null
  plan_name: string | null
  expires_at: string | null
  pending_request: boolean
}

export type RestauranteDePlataforma = CuentaBase & {
  food_court: string | null
  /** Está en la prueba gratis: `expires_at` es cuándo se le acaba. */
  is_trial: boolean
  staff: number
  orders_30d: number
}

export type PlazoletaDePlataforma = CuentaBase & { locals: number; tables: number }

export type PagoDeCuenta = {
  id: number
  plan_name: string | null
  status: string
  is_trial: boolean
  cycle: CicloCobro
  from: string
  to: string
  reference: string | null
  amount: number | null
}

type DetalleBase = {
  currency: string
  timezone: string
  admins: { name: string; email: string; last_login_at: string | null }[]
  usage: Record<string, UsoDeCupo>
  history: PagoDeCuenta[]
  requests: SolicitudPlan[]
}

export type DetalleRestaurante = RestauranteDePlataforma &
  DetalleBase & { phone: string | null; address: string | null }

export type DetallePlazoleta = PlazoletaDePlataforma &
  DetalleBase & {
    address: string | null
    restaurants: { id: number; name: string; plan_name: string | null; is_active: boolean }[]
  }

export type SolicitudDePlataforma = SolicitudPlan & {
  type: AudienciaPlan
  account_id: number | null
  account_name: string | null
  /** Precio del plan en ese ciclo, para saber cuánto esperar. */
  price: number | null
}

export type PagoDePlataforma = PagoDeCuenta & {
  type: AudienciaPlan
  account_id: number
  account_name: string | null
  created_at: string | null
}

export type PlanDePlataforma = PlanPublico & { protected: boolean }

/** Carta desde foto: cuántas lecturas quedan este mes. */
export type UsoCartaFoto = {
  available: boolean
  limit: number
  used: number
  remaining: number
}

/** Lo que devolvió Claude, tal como lo manda `POST /menu-import/read`. */
export type BorradorCarta = {
  name: string
  /** Ya hay una categoría con ese nombre: los platos van a ella. */
  exists: boolean
  products: {
    name: string
    description: string | null
    /** null si no se leía en la foto. */
    price: number | null
    /** Ya hay un plato con ese nombre en la carta. */
    exists: boolean
  }[]
}[]
