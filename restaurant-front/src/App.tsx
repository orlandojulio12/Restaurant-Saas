import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { useSesion } from './features/auth/SesionContext'
import SesionPlazoleta from './features/plazoleta/SesionPlazoleta'
import { useSesionPlazoleta } from './features/plazoleta/useSesionPlazoleta'
import SesionPlataforma from './features/plataforma/SesionPlataforma'
import { useSesionPlataforma } from './features/plataforma/useSesionPlataforma'
import type { Rol } from './api/tipos'

// Cada pantalla se descarga al abrirla: quien llega a la portada o escanea un
// QR no tiene por qué bajarse el panel entero.
const Portada = lazy(() => import('./features/portada/Portada'))
const MenuPublico = lazy(() => import('./features/publico/MenuPublico'))
const CartaLote = lazy(() => import('./features/publico/CartaLote'))
const Entrar = lazy(() => import('./features/auth/Entrar'))
const Registro = lazy(() => import('./features/auth/Registro'))
const Recuperar = lazy(() => import('./features/auth/Recuperar'))
const Restablecer = lazy(() => import('./features/auth/Restablecer'))
const Cocina = lazy(() => import('./features/cocina/Cocina'))
const Inventario = lazy(() => import('./features/inventario/Inventario'))
const Menu = lazy(() => import('./features/menu/Menu'))
const CartaDesdeFoto = lazy(() => import('./features/menu/CartaDesdeFoto'))
const Mesas = lazy(() => import('./features/mesas/Mesas'))
const Finanzas = lazy(() => import('./features/finanzas/Finanzas'))
const Inicio = lazy(() => import('./features/inicio/Inicio'))
const Ajustes = lazy(() => import('./features/ajustes/Ajustes'))
const QrDelLocal = lazy(() => import('./features/ajustes/QrDelLocal'))
const Caja = lazy(() => import('./features/caja/Caja'))
const Clientes = lazy(() => import('./features/clientes/Clientes'))
const Cobrar = lazy(() => import('./features/pedidos/Cobrar'))
const NuevoPedido = lazy(() => import('./features/pedidos/NuevoPedido'))
const Pedidos = lazy(() => import('./features/pedidos/Pedidos'))
const PedidoDetalle = lazy(() => import('./features/pedidos/PedidoDetalle'))
const Reportes = lazy(() => import('./features/reportes/Reportes'))
const EntrarPlazoleta = lazy(() => import('./features/plazoleta/EntrarPlazoleta'))
const RegistroPlazoleta = lazy(() => import('./features/plazoleta/RegistroPlazoleta'))
const LayoutPlazoleta = lazy(() => import('./features/plazoleta/LayoutPlazoleta'))
const Locales = lazy(() => import('./features/plazoleta/Locales'))
const MesasPlazoleta = lazy(() => import('./features/plazoleta/MesasPlazoleta'))
const QrPlazoleta = lazy(() => import('./features/plazoleta/QrPlazoleta'))
const AjustesPlazoleta = lazy(() => import('./features/plazoleta/AjustesPlazoleta'))
const PlanPlazoleta = lazy(() => import('./features/plazoleta/PlanPlazoleta'))
const EntrarPlataforma = lazy(() => import('./features/plataforma/EntrarPlataforma'))
const LayoutPlataforma = lazy(() => import('./features/plataforma/LayoutPlataforma'))
const ResumenPlataforma = lazy(() => import('./features/plataforma/Resumen'))
const SolicitudesPlataforma = lazy(() => import('./features/plataforma/Solicitudes'))
const CuentasPlataforma = lazy(() => import('./features/plataforma/Cuentas'))
const PlanesPlataforma = lazy(() => import('./features/plataforma/Planes'))
const PagosPlataforma = lazy(() => import('./features/plataforma/Pagos'))

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Esperando />}>
        <Routes>
          {/* Sin sesión, la portada; con sesión, cada quien a su puesto. */}
          <Route path="/" element={<Raiz />} />

          {/* Pública: la abre el comensal desde el QR, sin sesión ni panel. */}
          <Route path="/m/:slug" element={<MenuPublico />} />
          <Route path="/p/:slug" element={<CartaLote />} />

          <Route path="/entrar" element={<SoloInvitados><Entrar /></SoloInvitados>} />
          <Route path="/registro" element={<SoloInvitados><Registro /></SoloInvitados>} />
          <Route path="/recuperar" element={<SoloInvitados><Recuperar /></SoloInvitados>} />
          {/* Sin SoloInvitados: el enlace del correo puede abrirse con otra sesión abierta. */}
          <Route path="/restablecer" element={<Restablecer />} />

          <Route element={<Protegida><Layout /></Protegida>}>
            <Route path="/inicio" element={<Inicio />} />
            <Route path="/mesas" element={<Mesas />} />
            <Route path="/pedidos" element={<Pedidos />} />
            <Route path="/pedidos/nuevo" element={<NuevoPedido />} />
            <Route path="/pedidos/:id" element={<PedidoDetalle />} />
            <Route path="/pedidos/:id/cobrar" element={<Cobrar />} />
            <Route path="/cocina" element={<Cocina />} />
            <Route path="/menu" element={<Menu />} />
            <Route path="/menu/desde-foto" element={<CartaDesdeFoto />} />
            <Route path="/inventario" element={<Inventario />} />
            <Route path="/reportes" element={<Reportes />} />
            <Route path="/finanzas" element={<Finanzas />} />
            <Route path="/caja" element={<Caja />} />
            <Route path="/clientes" element={<Clientes />} />
            <Route path="/ajustes" element={<Ajustes />} />
            <Route path="/ajustes/qr" element={<QrDelLocal />} />
          </Route>

          {/* El lote: otra sesión y otro token, aparte de la del restaurante. */}
          <Route element={<SesionPlazoleta><Outlet /></SesionPlazoleta>}>
            <Route
              path="/plazoleta/entrar"
              element={<InvitadoPlazoleta><EntrarPlazoleta /></InvitadoPlazoleta>}
            />
            <Route
              path="/plazoleta/registro"
              element={<InvitadoPlazoleta><RegistroPlazoleta /></InvitadoPlazoleta>}
            />

            <Route element={<ProtegidaPlazoleta><LayoutPlazoleta /></ProtegidaPlazoleta>}>
              <Route path="/plazoleta" element={<Locales />} />
              <Route path="/plazoleta/mesas" element={<MesasPlazoleta />} />
              <Route path="/plazoleta/mesas/qr" element={<QrPlazoleta />} />
              <Route path="/plazoleta/plan" element={<PlanPlazoleta />} />
              <Route path="/plazoleta/ajustes" element={<AjustesPlazoleta />} />
            </Route>
          </Route>

          {/* Talva: tercera sesión, la del dueño del producto. */}
          <Route element={<SesionPlataforma><Outlet /></SesionPlataforma>}>
            <Route
              path="/plataforma/entrar"
              element={<InvitadoPlataforma><EntrarPlataforma /></InvitadoPlataforma>}
            />
            <Route element={<ProtegidaPlataforma><LayoutPlataforma /></ProtegidaPlataforma>}>
              <Route path="/plataforma" element={<ResumenPlataforma />} />
              <Route path="/plataforma/solicitudes" element={<SolicitudesPlataforma />} />
              <Route path="/plataforma/cuentas" element={<CuentasPlataforma />} />
              <Route path="/plataforma/planes" element={<PlanesPlataforma />} />
              <Route path="/plataforma/pagos" element={<PagosPlataforma />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

function Raiz() {
  const { sesion, cargando } = useSesion()

  if (cargando) return <Esperando />

  return sesion ? <Aterrizaje /> : <Portada />
}

/** Cada rol aterriza donde trabaja, no en un panel genérico. */
function Aterrizaje() {
  const { sesion } = useSesion()

  const destino: Record<Rol, string> = {
    // Solo el administrador aterriza en el panel: a quien atiende mesas le
    // sirve mas el plano que un resumen de cifras.
    admin: '/inicio',
    waiter: '/mesas',
    cashier: '/mesas',
    kitchen: '/cocina',
  }

  return <Navigate to={destino[sesion!.usuario.role]} replace />
}

function Protegida({ children }: { children: ReactNode }) {
  const { sesion, cargando } = useSesion()

  if (cargando) return <Esperando />
  if (!sesion) return <Navigate to="/entrar" replace />

  return <>{children}</>
}

function SoloInvitados({ children }: { children: ReactNode }) {
  const { sesion, cargando } = useSesion()

  if (cargando) return <Esperando />
  if (sesion) return <Navigate to="/" replace />

  return <>{children}</>
}

function ProtegidaPlazoleta({ children }: { children: ReactNode }) {
  const { sesion, cargando } = useSesionPlazoleta()

  if (cargando) return <Esperando />
  if (!sesion) return <Navigate to="/plazoleta/entrar" replace />

  return <>{children}</>
}

function InvitadoPlazoleta({ children }: { children: ReactNode }) {
  const { sesion, cargando } = useSesionPlazoleta()

  if (cargando) return <Esperando />
  if (sesion) return <Navigate to="/plazoleta" replace />

  return <>{children}</>
}

function ProtegidaPlataforma({ children }: { children: ReactNode }) {
  const { admin, cargando } = useSesionPlataforma()

  if (cargando) return <Esperando />
  if (!admin) return <Navigate to="/plataforma/entrar" replace />

  return <>{children}</>
}

function InvitadoPlataforma({ children }: { children: ReactNode }) {
  const { admin, cargando } = useSesionPlataforma()

  if (cargando) return <Esperando />
  if (admin) return <Navigate to="/plataforma" replace />

  return <>{children}</>
}

function Esperando() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-piedra-50">
      <span className="text-sm text-piedra-500">Cargando…</span>
    </div>
  )
}
