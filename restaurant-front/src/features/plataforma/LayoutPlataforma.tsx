import { Suspense, type ComponentType } from 'react'
import { MotionConfig } from 'motion/react'
import { useQuery } from '@tanstack/react-query'
import { Building2, Gem, Inbox, LayoutDashboard, Receipt } from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { LogOut } from '../../components/iconos/log-out'
import { ImagotipoTalva, IsotipoTalva } from '../../components/marca/Talva'
import { useTitulo } from '../../lib/useTitulo'
import { plataforma } from './clientePlataforma'
import { useSesionPlataforma } from './useSesionPlataforma'

const MENU: { a: string; texto: string; icono: ComponentType<{ size?: number }>; aviso?: boolean }[] = [
  { a: '/plataforma', texto: 'Resumen', icono: LayoutDashboard },
  { a: '/plataforma/solicitudes', texto: 'Solicitudes', icono: Inbox, aviso: true },
  { a: '/plataforma/cuentas', texto: 'Cuentas', icono: Building2 },
  { a: '/plataforma/planes', texto: 'Planes', icono: Gem },
  { a: '/plataforma/pagos', texto: 'Pagos', icono: Receipt },
]

/**
 * El panel de Talva. Mismo armazón que los paneles de cliente, pero aquí no hay
 * un local debajo del logo: la marca es la única identidad.
 */
export default function LayoutPlataforma() {
  const { admin, salir } = useSesionPlataforma()
  const { pathname } = useLocation()

  useTitulo([...MENU].reverse().find((e) => pathname.startsWith(e.a))?.texto)

  // El número de solicitudes pendientes es lo único que reclama atención: se
  // refresca solo, sin necesidad de entrar a la pantalla.
  const resumen = useQuery({
    queryKey: ['plataforma', 'resumen'],
    queryFn: plataforma.resumen,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
  const pendientes = resumen.data?.pending_requests ?? 0

  const Insignia = ({ claro }: { claro?: boolean }) =>
    pendientes > 0 ? (
      <span
        className={`cifras ml-auto rounded-full px-2 py-0.5 text-xs font-bold ${
          claro ? 'bg-champana text-tinta' : 'bg-verde text-marfil'
        }`}
        aria-label={`${pendientes} pendientes`}
      >
        {pendientes}
      </span>
    ) : null

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-marfil">
        <aside className="fondo-verde fixed inset-y-0 left-0 hidden w-60 flex-col text-marfil lg:flex">
          <div className="px-5 pb-2 pt-6">
            <ImagotipoTalva alto={26} />
          </div>
          <p className="mb-5 px-5 text-xs font-semibold uppercase text-salvia" style={{ letterSpacing: '0.14em' }}>
            Plataforma
          </p>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3">
            {MENU.map(({ a, texto, icono: Icono, aviso }) => (
              <NavLink
                key={a}
                to={a}
                end={a === '/plataforma'}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
                    isActive ? 'bg-marfil text-verde' : 'text-piedra-200 hover:bg-white/10 hover:text-marfil'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span aria-hidden>
                      <Icono size={19} />
                    </span>
                    {texto}
                    {aviso && <Insignia claro={!isActive} />}
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="border-t border-white/10 p-3">
            <div className="px-2 pb-2">
              <p className="truncate text-sm font-semibold">{admin?.name}</p>
              <p className="truncate text-xs text-piedra-200">{admin?.email}</p>
            </div>
            <button
              onClick={salir}
              className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-sm font-medium text-piedra-200 transition hover:bg-white/10"
            >
              <LogOut size={18} aria-hidden /> Cerrar sesión
            </button>
          </div>
        </aside>

        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-linea bg-white px-4 py-3 lg:hidden">
          <span className="flex items-center gap-2.5">
            <IsotipoTalva alto={26} className="shrink-0 text-verde" />
            <span className="font-bold text-tinta">Plataforma</span>
          </span>
          <button onClick={salir} className="min-h-11 rounded-lg px-3 text-sm font-medium text-piedra-500">
            Salir
          </button>
        </header>

        <main className="pb-24 lg:ml-60 lg:pb-0">
          <Suspense fallback={<div className="m-4 h-64 animate-pulse rounded-3xl bg-piedra-200" />}>
            <Outlet />
          </Suspense>
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-linea bg-white lg:hidden">
          {MENU.map(({ a, texto, icono: Icono, aviso }) => (
            <NavLink
              key={a}
              to={a}
              end={a === '/plataforma'}
              className={({ isActive }) =>
                `relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  isActive ? 'text-verde' : 'text-piedra-500'
                }`
              }
            >
              <span aria-hidden className="flex h-7 items-center">
                <Icono size={20} />
              </span>
              {texto}
              {aviso && pendientes > 0 && (
                <span className="cifras absolute right-[calc(50%-1.4rem)] top-1.5 rounded-full bg-verde px-1.5 text-[10px] font-bold leading-4 text-marfil">
                  {pendientes}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </div>
    </MotionConfig>
  )
}
