import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { useSesion } from './features/auth/SesionContext'
import type { Rol } from './api/tipos'

// Cada pantalla se descarga al abrirla: quien llega a la portada o escanea un
// QR no tiene por qué bajarse el panel entero.
const Portada = lazy(() => import('./features/portada/Portada'))
const MenuPublico = lazy(() => import('./features/publico/MenuPublico'))
const Entrar = lazy(() => import('./features/auth/Entrar'))
const Registro = lazy(() => import('./features/auth/Registro'))
const Cocina = lazy(() => import('./features/cocina/Cocina'))
const Inventario = lazy(() => import('./features/inventario/Inventario'))
const Menu = lazy(() => import('./features/menu/Menu'))
const Mesas = lazy(() => import('./features/mesas/Mesas'))
const Finanzas = lazy(() => import('./features/finanzas/Finanzas'))
const Inicio = lazy(() => import('./features/inicio/Inicio'))
const Ajustes = lazy(() => import('./features/ajustes/Ajustes'))
const QrImprimibles = lazy(() => import('./features/ajustes/QrImprimibles'))
const Clientes = lazy(() => import('./features/clientes/Clientes'))
const Cobrar = lazy(() => import('./features/pedidos/Cobrar'))
const NuevoPedido = lazy(() => import('./features/pedidos/NuevoPedido'))
const Pedidos = lazy(() => import('./features/pedidos/Pedidos'))
const PedidoDetalle = lazy(() => import('./features/pedidos/PedidoDetalle'))
const Reportes = lazy(() => import('./features/reportes/Reportes'))

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Esperando />}>
        <Routes>
          {/* Sin sesión, la portada; con sesión, cada quien a su puesto. */}
          <Route path="/" element={<Raiz />} />

          {/* Pública: la abre el comensal desde el QR, sin sesión ni panel. */}
          <Route path="/m/:slug" element={<MenuPublico />} />

          <Route path="/entrar" element={<SoloInvitados><Entrar /></SoloInvitados>} />
          <Route path="/registro" element={<SoloInvitados><Registro /></SoloInvitados>} />

          <Route element={<Protegida><Layout /></Protegida>}>
            <Route path="/inicio" element={<Inicio />} />
            <Route path="/mesas" element={<Mesas />} />
            <Route path="/pedidos" element={<Pedidos />} />
            <Route path="/pedidos/nuevo" element={<NuevoPedido />} />
            <Route path="/pedidos/:id" element={<PedidoDetalle />} />
            <Route path="/pedidos/:id/cobrar" element={<Cobrar />} />
            <Route path="/cocina" element={<Cocina />} />
            <Route path="/menu" element={<Menu />} />
            <Route path="/inventario" element={<Inventario />} />
            <Route path="/reportes" element={<Reportes />} />
            <Route path="/finanzas" element={<Finanzas />} />
            <Route path="/clientes" element={<Clientes />} />
            <Route path="/ajustes" element={<Ajustes />} />
            <Route path="/ajustes/qr" element={<QrImprimibles />} />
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

function Esperando() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-piedra-50">
      <span className="text-sm text-piedra-500">Cargando…</span>
    </div>
  )
}
