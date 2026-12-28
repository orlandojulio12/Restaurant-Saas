import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { gestionInventario, type Ingrediente } from '../../api/gestion'
import { Vacio } from '../../components/ui'
import { dinero } from '../../lib/formato'

const COBERTURAS = [3, 7, 15] as const

/** Las cantidades se redondean hacia arriba a algo que se pueda pedir. */
function aPedir(cantidad: number): number {
  return cantidad >= 10 ? Math.ceil(cantidad) : Math.ceil(cantidad * 10) / 10
}

/**
 * La lista de compras sugerida.
 *
 * Sale del consumo real de las últimas cuatro semanas, así que con poco
 * historial se equivoca: lo dice arriba en vez de presentarse como exacta. Se
 * copia como texto para mandarla al proveedor por WhatsApp, que es como se
 * pide de verdad, y cada línea abre la entrada cuando llega la mercancía.
 */
export default function ListaCompras({
  ingredientes,
  moneda,
  onEntrada,
}: {
  ingredientes: Ingrediente[]
  moneda: string
  onEntrada: (i: Ingrediente) => void
}) {
  const [dias, setDias] = useState<(typeof COBERTURAS)[number]>(7)
  const [copiado, setCopiado] = useState(false)

  const compras = useQuery({
    queryKey: ['compras', dias],
    queryFn: () => gestionInventario.comprasSugeridas(dias),
  })

  const items = compras.data?.items ?? []

  async function copiar() {
    const texto = [
      `Pedido para ${dias} días:`,
      ...items.map((l) => `• ${l.name}: ${aPedir(l.suggested)} ${l.unit}`),
    ].join('\n')

    await navigator.clipboard.writeText(texto)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2500)
  }

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="radiogroup" aria-label="Para cuántos días" className="flex gap-2">
          {COBERTURAS.map((d) => (
            <button
              key={d}
              role="radio"
              aria-checked={dias === d}
              onClick={() => setDias(d)}
              className={`min-h-11 rounded-xl px-4 text-sm font-semibold transition ${
                dias === d
                  ? 'bg-marca-600 text-white'
                  : 'bg-white text-piedra-700 ring-1 ring-piedra-200 hover:ring-piedra-300'
              }`}
            >
              {d} días
            </button>
          ))}
        </div>

        {items.length > 0 && (
          <button
            onClick={copiar}
            className="min-h-11 rounded-xl px-4 text-sm font-semibold text-marca-700 ring-1 ring-marca-600/40 hover:bg-marca-50"
          >
            {copiado ? 'Copiada ✓' : 'Copiar lista'}
          </button>
        )}
      </div>

      <p className="mb-4 text-sm text-piedra-600">
        Calculada con lo que se gastó en los últimos {compras.data?.history ?? 28} días: pedidos
        cerrados y merma. Si el negocio lleva poco con Talva, tómala
        como punto de partida.
      </p>

      {compras.isLoading ? (
        <div className="h-24 animate-pulse rounded-2xl bg-piedra-100" />
      ) : items.length === 0 ? (
        <Vacio
          titulo="No hace falta comprar nada"
          texto={`Con lo que hay alcanza para los próximos ${dias} días sin bajar del mínimo.`}
        />
      ) : (
        <>
          <ul className="divide-y divide-piedra-200 overflow-hidden rounded-2xl border border-piedra-200 bg-white">
            {items.map((l) => {
              const ingrediente = ingredientes.find((i) => i.id === l.ingredient_id)
              const urgente = l.days_left !== null && l.days_left < 2

              return (
                <li key={l.ingredient_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-piedra-900">{l.name}</p>
                    <p className={`cifras text-sm ${urgente ? 'font-semibold text-cancelado' : 'text-piedra-600'}`}>
                      Hay {l.stock} {l.unit} ·{' '}
                      {l.days_left === null
                        ? 'sin consumo registrado'
                        : l.days_left < 1
                          ? 'se acaba hoy'
                          : `alcanza ~${Math.floor(l.days_left)} día${Math.floor(l.days_left) === 1 ? '' : 's'}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="cifras font-bold text-piedra-900">
                      {aPedir(l.suggested)} {l.unit}
                    </p>
                    <p className="cifras text-sm text-piedra-600">{dinero(l.cost, moneda)}</p>
                  </div>
                  {ingrediente && (
                    <button
                      onClick={() => onEntrada(ingrediente)}
                      className="min-h-11 rounded-xl px-3 text-sm font-medium text-marca-700 hover:bg-marca-50"
                    >
                      Llegó
                    </button>
                  )}
                </li>
              )
            })}
          </ul>

          <p className="cifras mt-3 text-right text-sm text-piedra-600">
            Costo estimado:{' '}
            <strong className="text-piedra-900">{dinero(compras.data?.total_cost ?? 0, moneda)}</strong>
          </p>
        </>
      )}
    </section>
  )
}
