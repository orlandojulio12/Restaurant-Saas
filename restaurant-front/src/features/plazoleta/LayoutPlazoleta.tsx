import { Suspense, type ComponentType } from 'react'
import { MotionConfig } from 'motion/react'
import { Armchair, Gem, Store } from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { LogOut } from '../../components/iconos/log-out'
import { Settings } from '../../components/iconos/settings'
import { useTitulo } from '../../lib/useTitulo'
import { ImagotipoTalva, IsotipoTalva } from '../../components/marca/Talva'
import { LogoDelLocal } from '../../components/marca/LogoDelLocal'
import { useSesionPlazoleta } from './useSesionPlazoleta'

const MENU: { a: string; texto: string; icono: ComponentType<{ size?: number }> }[] = [
  { a: '/plazoleta', texto: 'Locales', icono: Store },
  { a: '/plazoleta/mesas', texto: 'Mesas', icono: Armchair },
  { a: '/plazoleta/plan', texto: 'Plan', icono: Gem },
  { a: '/plazoleta/ajustes', texto: 'Ajustes', icono: Settings },
]

/** El armazón del panel del lote: cuatro secciones, así que no hace falta «Más». */
export default function LayoutPlazoleta() {
  const { sesion, salir } = useSesionPlazoleta()
  const { pathname } = useLocation()

  useTitulo(
    [...MENU].reverse().find((e) => pathname.startsWith(e.a))?.texto,
  )

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-marfil">
        <aside className="fondo-verde fixed inset-y-0 left-0 hidden w-60 flex-col text-marfil lg:flex">
          <div className="px-5 pb-4 pt-6">
            <ImagotipoTalva alto={26} />
          </div>

          <div className="mx-3 mb-4 flex items-center gap-2.5 rounded-[14px] bg-white/[0.07] p-2.5">
            <LogoDelLocal nombre={sesion?.food_court.name ?? ''} logo={sesion?.food_court.logo_url ?? null} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{sesion?.food_court.name}</span>
              <span className="block text-xs text-piedra-200">Tu plazoleta</span>
            </span>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3">
            {MENU.map(({ a, texto, icono: Icono }) => (
              <NavLink
                key={a}
                to={a}
                end={a === '/plazoleta'}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
                    isActive ? 'bg-marfil text-verde' : 'text-piedra-200 hover:bg-white/10 hover:text-marfil'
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
              <p className="text-xs text-piedra-200">Administrador de la plazoleta</p>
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
          <span className="flex min-w-0 items-center gap-2.5">
            <IsotipoTalva alto={26} className="shrink-0 text-verde" />
            <span className="truncate font-bold text-piedra-900">{sesion?.food_court.name}</span>
          </span>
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
