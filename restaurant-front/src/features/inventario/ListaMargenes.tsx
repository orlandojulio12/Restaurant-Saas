import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { gestionInventario } from '../../api/gestion'
import { Vacio } from '../../components/ui'
import { dinero } from '../../lib/formato'

/**
 * El margen de cada plato, con los que se comen demasiado del precio arriba.
 *
 * La cifra que importa es qué parte del precio se va en ingredientes: el
 * margen en pesos engaña, porque 10.000 de margen es mucho en una empanada y
 * poco en una bandeja. Para cada plato en rojo se dice a qué precio volvería
 * al objetivo; subirlo o cambiar la receta lo decide el dueño.
 */
export default function ListaMargenes({ moneda }: { moneda: string }) {
  const margenes = useQuery({ queryKey: ['margenes'], queryFn: gestionInventario.margenes })

  if (margenes.isLoading) return <div className="h-24 animate-pulse rounded-2xl bg-piedra-100" />

  const datos = margenes.data
  if (!datos || datos.products.length === 0) {
    return (
      <Vacio
        titulo="Ningún plato tiene receta todavía"
        texto="El margen sale de la receta: cuánto lleva cada plato y cuánto cuesta cada ingrediente. Defínela desde el menú."
      />
    )
  }

  return (
    <section>
      <p className="mb-4 text-sm text-piedra-600">
        Un plato sale en rojo cuando los ingredientes se llevan más del{' '}
        <strong className="text-piedra-900">{datos.target} %</strong> de su precio.{' '}
        <Link to="/ajustes" className="inline-flex min-h-11 items-center font-semibold text-marca-700 underline underline-offset-4">
          Cambiar el objetivo
        </Link>
      </p>

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {datos.products.map((p) => (
          <li
            key={p.product_id}
            className={`rounded-2xl border-2 bg-white p-4 ${p.is_red ? 'border-cancelado' : 'border-piedra-200'}`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 font-semibold text-piedra-900">{p.name}</p>
              {p.is_red && (
                <span className="shrink-0 rounded-full bg-cancelado-suave px-2 py-0.5 text-xs font-semibold text-cancelado">
                  En rojo
                </span>
              )}
            </div>

            <p className={`cifras mt-1 text-2xl font-bold ${p.is_red ? 'text-cancelado' : 'text-piedra-900'}`}>
              {p.food_cost === null ? '—' : `${p.food_cost} %`}
              <span className="ml-1 text-sm font-medium text-piedra-600">en ingredientes</span>
            </p>

            <p className="cifras mt-1 text-sm text-piedra-600">
              Precio {dinero(p.price, moneda)} · costo {dinero(p.cost, moneda)} · margen{' '}
              {dinero(p.margin, moneda)}
            </p>

            {p.suggested_price !== null && (
              <p className="cifras mt-2 rounded-lg bg-cancelado-suave px-3 py-2 text-sm text-cancelado">
                Para volver al {datos.target} % costaría {dinero(p.suggested_price, moneda)}, o una
                receta más barata.
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
