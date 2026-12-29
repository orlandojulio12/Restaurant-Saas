import { Suspense, useEffect, useState, type ComponentType } from 'react'
import { motion, MotionConfig } from 'motion/react'
import {
  Armchair,
  Banknote,
  ChefHat,
  Package,
  ReceiptText,
  type LucideIcon,
} from 'lucide-react'
import { BookOpen } from './iconos/book-open'
import { ChartColumn } from './iconos/chart-column'
import { Ellipsis } from './iconos/ellipsis'
import { LayoutDashboard } from './iconos/layout-dashboard'
import { LogOut } from './iconos/log-out'
import { Settings } from './iconos/settings'
import { Users } from './iconos/users'
import { Wallet } from './iconos/wallet'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useSesion } from '../features/auth/SesionContext'
import { ImagotipoTalva, IsotipoTalva } from './marca/Talva'
import { LogoDelLocal } from './marca/LogoDelLocal'
import { useTitulo } from '../lib/useTitulo'
import { useEnLinea } from '../lib/useEnLinea'
import ColaPedidos from './ColaPedidos'
import type { Rol } from '../api/tipos'

type Modulo = 'whatsapp' | 'inventory' | 'reports' | 'financials'

type Entrada = {
  a: string
  texto: string
  /** Los de Animate UI se mueven al pasar por encima; los demás, con CSS. */
  icono: ComponentType<{ size?: number; animate?: boolean; className?: string }>
  roles: Rol[]
  plan?: Modulo
  /** En móvil solo caben unas pocas; el resto va al menú "Más". */
  principal?: boolean
}

/** Los de lucide no se animan: se les quita `animate` para que no llegue al SVG. */
function quieto(Icono: LucideIcon) {
  return function IconoQuieto({ size, className }: { size?: number; animate?: boolean; className?: string }) {
    return <Icono size={size} className={className} />
  }
}

const ArmchairFijo = quieto(Armchair)
const ReceiptTextFijo = quieto(ReceiptText)
const ChefHatFijo = quieto(ChefHat)
const PackageFijo = quieto(Package)
const BanknoteFijo = quieto(Banknote)

/*
  Cada rol ve solo lo suyo. No es cosmético: un panel con ocho opciones
  irrelevantes obliga a leerlas todas para encontrar la que sirve, y en cocina
  o en sala eso se paga en segundos por pedido.
*/
const MENU: Entrada[] = [
  { a: '/inicio', texto: 'Inicio', icono: LayoutDashboard, roles: ['admin'], principal: true },
  { a: '/mesas', texto: 'Mesas', icono: ArmchairFijo, roles: ['admin', 'waiter', 'cashier'], principal: true },
  { a: '/pedidos', texto: 'Pedidos', icono: ReceiptTextFijo, roles: ['admin', 'waiter', 'cashier'], principal: true },
  { a: '/cocina', texto: 'Cocina', icono: ChefHatFijo, roles: ['admin', 'kitchen'], principal: true },
  { a: '/menu', texto: 'Menú', icono: BookOpen, roles: ['admin'], principal: true },
  { a: '/caja', texto: 'Caja', icono: BanknoteFijo, roles: ['admin', 'cashier'] },
  { a: '/inventario', texto: 'Inventario', icono: PackageFijo, roles: ['admin'], plan: 'inventory' },
  { a: '/reportes', texto: 'Reportes', icono: ChartColumn, roles: ['admin'], plan: 'reports' },
  { a: '/finanzas', texto: 'Finanzas', icono: Wallet, roles: ['admin'], plan: 'financials' },
  { a: '/clientes', texto: 'Clientes', icono: Users, roles: ['admin', 'cashier'] },
  { a: '/ajustes', texto: 'Ajustes', icono: Settings, roles: ['admin'] },
]

export default function Layout() {
  const { sesion, salir, puede, tienePlan } = useSesion()
  const { pathname } = useLocation()
  const [masAbierto, setMasAbierto] = useState(false)
  const enLinea = useEnLinea()

  // Se cierra al navegar: si no, la hoja tapa la pantalla recién abierta.
  useEffect(() => setMasAbierto(false), [pathname])

  const visibles = MENU.filter(
    (e) => puede(e.roles) && (!e.plan || tienePlan(e.plan)),
  )

  // Cuatro en la barra y el resto tras "Más": con cinco no cabe el acceso al
  // resto y se perdían secciones enteras.
  const enBarra = visibles.length <= 5 ? visibles : visibles.slice(0, 4)
  const enMas = visibles.length <= 5 ? [] : visibles.slice(4)

  useTitulo(MENU.find((e) => pathname.startsWith(e.a))?.texto)

  // La cocina va a pantalla completa: es una pantalla colgada que se mira de
  // lejos, y cualquier barra le roba sitio a lo único que importa.
  const sinMarco = pathname.startsWith('/cocina')

  if (sinMarco) {
    return <Outlet />
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-dvh bg-marfil">
      {/* Lateral en escritorio */}
      {/* El armazón es de Talva; lo que se administra, del local. Por eso
          arriba va el producto y justo debajo el restaurante con su logo. */}
      <aside className="fondo-verde fixed inset-y-0 left-0 hidden w-60 flex-col text-marfil lg:flex">
        <div className="px-5 pb-4 pt-6">
          <ImagotipoTalva alto={26} />
        </div>

        <div className="mx-3 mb-4 flex items-center gap-2.5 rounded-[14px] bg-white/[0.07] p-2.5">
          <LogoDelLocal nombre={sesion?.restaurante.name ?? ''} logo={sesion?.restaurante.logo_url ?? null} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{sesion?.restaurante.name}</span>
            <span className="block text-xs text-piedra-200">Tu local</span>
          </span>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {visibles.map((e) => (
            <EnlaceLateral key={e.a} entrada={e} />
          ))}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="px-2 pb-2">
            <p className="truncate text-sm font-semibold">{sesion?.usuario.name}</p>
            <p className="text-xs text-piedra-200">{etiquetaRol(sesion?.usuario.role)}</p>
          </div>
          <button
            onClick={salir}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-sm font-medium
                       text-piedra-200 transition hover:bg-white/10"
          >
            <LogOut size={18} aria-hidden /> Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Cabecera en móvil */}
      <header
        className="sticky top-0 z-10 flex items-center justify-between border-b
                   border-piedra-200 bg-white px-4 py-3 lg:hidden"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <IsotipoTalva alto={26} className="shrink-0 text-verde" />
          <span className="truncate font-bold text-piedra-900">{sesion?.restaurante.name}</span>
        </span>
        <button
          onClick={salir}
          className="min-h-11 rounded-lg px-3 text-sm font-medium text-piedra-500"
        >
          Salir
        </button>
      </header>

      <main className="pb-24 lg:ml-60 lg:pb-0">
        {!enLinea && (
          <p role="status" className="sticky top-0 z-30 bg-piedra-900 px-4 py-2.5 text-center text-sm font-semibold text-white">
            Sin conexión. Ves lo último que cargó; los pedidos nuevos se guardan y salen al volver.
            Cobrar y cambiar estados esperan a la señal.
          </p>
        )}
        <ColaPedidos />
        {/* Cada pantalla entra subiendo un poco. Sin animación de salida: en
            sala, esperar a que se vaya la anterior es tiempo perdido. */}
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        >
          <Suspense fallback={<div className="m-4 h-64 animate-pulse rounded-3xl bg-piedra-200" />}>
            <Outlet />
          </Suspense>
        </motion.div>
      </main>

      {/* Barra inferior: al alcance del pulgar, que es como se usa esto de pie
          entre mesas. En la barra solo caben cuatro, así que el resto va tras
          "Más" — antes se recortaba la lista y un administrador en tablet
          simplemente no podía llegar a reportes, finanzas, clientes ni ajustes. */}
      <nav
        className="fixed inset-x-0 bottom-0 z-20 flex border-t border-piedra-200
                   bg-white lg:hidden"
      >
        {enBarra.map((e) => (
          <NavLink
            key={e.a}
            to={e.a}
            className={({ isActive }) =>
              [
                'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5',
                'text-[11px] font-medium',
                isActive ? 'text-marca-700' : 'text-piedra-500',
              ].join(' ')
            }
          >
            {({ isActive }) => (
              <>
                <span aria-hidden className="relative flex h-7 w-12 items-center justify-center">
                  {isActive && (
                    <motion.span layoutId="barra-activa" className="absolute inset-0 rounded-full bg-marca-100" />
                  )}
                  <e.icono size={20} animate={isActive} className="relative" />
                </span>
                {e.texto}
              </>
            )}
          </NavLink>
        ))}

        {enMas.length > 0 && (
          <button
            onClick={() => setMasAbierto(true)}
            aria-expanded={masAbierto}
            className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5
                        text-[11px] font-medium ${
                          enMas.some((e) => pathname.startsWith(e.a))
                            ? 'text-marca-700'
                            : 'text-piedra-500'
                        }`}
          >
            <span aria-hidden className="flex h-7 items-center">
              <Ellipsis size={20} />
            </span>
            Más
          </button>
        )}
      </nav>

      {masAbierto && (
        <div
          className="fixed inset-0 z-30 flex items-end bg-black/40 lg:hidden"
          onClick={() => setMasAbierto(false)}
        >
          <motion.div
            role="dialog"
            aria-label="Más secciones"
            onClick={(e) => e.stopPropagation()}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            transition={{ type: 'spring', stiffness: 340, damping: 34 }}
            className="w-full rounded-t-3xl bg-white p-4 pb-6"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-piedra-300" aria-hidden />

            <ul className="grid grid-cols-3 gap-2">
              {enMas.map((e) => (
                <li key={e.a}>
                  <NavLink
                    to={e.a}
                    className={({ isActive }) =>
                      [
                        'flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl',
                        'px-2 text-center text-xs font-semibold',
                        isActive ? 'bg-marca-50 text-marca-800' : 'bg-piedra-50 text-piedra-700',
                      ].join(' ')
                    }
                  >
                    <e.icono size={24} />
                    {e.texto}
                  </NavLink>
                </li>
              ))}
            </ul>

            <button
              onClick={() => setMasAbierto(false)}
              className="mt-3 min-h-12 w-full rounded-xl border border-piedra-300
                         font-semibold text-piedra-700"
            >
              Cerrar
            </button>
          </motion.div>
        </div>
      )}
    </div>
    </MotionConfig>
  )
}

function EnlaceLateral({ entrada: { a, texto, icono: Icono } }: { entrada: Entrada }) {
  const [encima, setEncima] = useState(false)

  return (
    <NavLink
      to={a}
      onMouseEnter={() => setEncima(true)}
      onMouseLeave={() => setEncima(false)}
      className={({ isActive }) =>
        `group relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
          isActive ? 'text-verde' : 'text-piedra-200 hover:bg-white/10 hover:text-marfil'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="lateral-activo"
              className="absolute inset-0 rounded-[10px] bg-marfil"
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            />
          )}
          <span aria-hidden className="relative transition-transform group-hover:scale-110">
            <Icono size={19} animate={encima} />
          </span>
          <span className="relative">{texto}</span>
        </>
      )}
    </NavLink>
  )
}

function etiquetaRol(rol?: Rol) {
  if (!rol) return ''

  return { admin: 'Administrador', waiter: 'Mesero', kitchen: 'Cocina', cashier: 'Caja' }[rol]
}
