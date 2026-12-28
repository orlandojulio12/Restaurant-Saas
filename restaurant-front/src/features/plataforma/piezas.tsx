import type { ReactNode } from 'react'

/** Piezas que repiten las pantallas de la plataforma. */

export function Encabezado({ titulo, bajada, accion }: { titulo: string; bajada?: string; accion?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-tinta">{titulo}</h1>
        {bajada && <p className="text-sm text-tinta-suave">{bajada}</p>}
      </div>
      {accion}
    </header>
  )
}

export function Tarjeta({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[14px] border border-linea bg-white p-5 ${className}`}>{children}</section>
}

export function Etiqueta({ tono, children }: { tono: 'verde' | 'arena' | 'alerta' | 'champana'; children: ReactNode }) {
  const clases = {
    verde: 'bg-marca-100 text-verde',
    arena: 'bg-arena text-tinta-suave',
    alerta: 'bg-cancelado-suave text-cancelado',
    champana: 'border border-champana bg-white text-champana-texto',
  }[tono]

  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${clases}`}>{children}</span>
}

export function Paginador({ pagina, ultima, onCambio }: { pagina: number; ultima: number; onCambio: (p: number) => void }) {
  if (ultima <= 1) return null
  return (
    <nav className="mt-4 flex items-center justify-center gap-2" aria-label="Paginación">
      <button
        disabled={pagina <= 1}
        onClick={() => onCambio(pagina - 1)}
        className="min-h-11 rounded-[10px] border border-linea bg-white px-4 text-sm font-semibold text-tinta disabled:opacity-40"
      >
        Anterior
      </button>
      <span className="cifras px-2 text-sm text-tinta-suave">
        {pagina} de {ultima}
      </span>
      <button
        disabled={pagina >= ultima}
        onClick={() => onCambio(pagina + 1)}
        className="min-h-11 rounded-[10px] border border-linea bg-white px-4 text-sm font-semibold text-tinta disabled:opacity-40"
      >
        Siguiente
      </button>
    </nav>
  )
}
