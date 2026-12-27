import { Suspense, type ComponentType } from 'react'
import { MotionConfig } from 'motion/react'
import { Armchair, Store } from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { LogOut } from '../../components/iconos/log-out'
import { Settings } from '../../components/iconos/settings'
import { useTitulo } from '../../lib/useTitulo'
import { useSesionPlazoleta } from './useSesionPlazoleta'

const MENU: { a: string; texto: string; icono: ComponentType<{ size?: number }> }[] = [
  { a: '/plazoleta', texto: 'Locales', icono: Store },
  { a: '/plazoleta/mesas', texto: 'Mesas', icono: Armchair },
  { a: '/plazoleta/ajustes', texto: 'Ajustes', icono: Settings },
]

/** El armazón del panel del lote: tres secciones, así que no hace falta «Más». */
export default function LayoutPlazoleta() {
  const { sesion, salir } = useSesionPlazoleta()
  const { pathname } = useLocation()

  useTitulo(
    [...MENU].reverse().find((e) => pathname.startsWith(e.a))?.texto,
  )

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-piedra-50">
        <aside className="brasas fixed inset-y-0 left-0 hidden w-60 flex-col text-white lg:flex">
          <div className="flex items-center gap-2.5 px-5 py-5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-marca-600">
              <Store size={20} aria-hidden />
            </span>
            <span className="truncate font-bold">{sesion?.food_court.name}</span>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3">
            {MENU.map(({ a, texto, icono: Icono }) => (
              <NavLink
                key={a}
                to={a}
                end={a === '/plazoleta'}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
                    isActive ? 'bg-azafran text-noche-900' : 'text-piedra-200 hover:bg-white/10'
                  }`
                }
              >
                <span aria-hidden>
                  <Icono size={19} />
                </span>
                {texto}
              </NavLink>
            ))}
          </nav>

          <div className="border-t border-white/10 p-3">
            <div className="px-2 pb-2">
              <p className="truncate text-sm font-semibold">{sesion?.admin.name}</p>
              <p className="text-xs text-piedra-300">Administrador de la plazoleta</p>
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

        <header
          className="sticky top-0 z-10 flex items-center justify-between border-b
                     border-piedra-200 bg-white px-4 py-3 lg:hidden"
        >
          <span className="truncate font-bold text-piedra-900">{sesion?.food_court.name}</span>
          <button
            onClick={salir}
            className="min-h-11 rounded-lg px-3 text-sm font-medium text-piedra-500"
          >
            Salir
          </button>
        </header>

        <main className="pb-24 lg:ml-60 lg:pb-0">
          <Suspense fallback={<div className="m-4 h-64 animate-pulse rounded-3xl bg-piedra-200" />}>
            <Outlet />
          </Suspense>
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-piedra-200 bg-white lg:hidden">
          {MENU.map(({ a, texto, icono: Icono }) => (
            <NavLink
              key={a}
              to={a}
              end={a === '/plazoleta'}
              className={({ isActive }) =>
                `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  isActive ? 'text-marca-700' : 'text-piedra-500'
                }`
              }
            >
              <span aria-hidden className="flex h-7 items-center">
                <Icono size={20} />
              </span>
              {texto}
            </NavLink>
          ))}
        </nav>
      </div>
    </MotionConfig>
  )
}
