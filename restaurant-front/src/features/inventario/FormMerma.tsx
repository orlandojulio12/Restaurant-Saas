import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { interpretarError } from '../../api/client'
import { gestionInventario, type Ingrediente } from '../../api/gestion'
import type { Producto } from '../../api/tipos'
import {
  AvisoError,
  BotonPrimario,
  BotonSecundario,
  Campo,
  claseEntrada,
  Hoja,
} from '../../components/ui'
import { dinero } from '../../lib/formato'

type Modo = 'plato' | 'ingrediente'

/** El motivo va primero en el movimiento: es por lo que se agrupa el resumen. */
const MOTIVOS = ['Se cayó', 'Se quemó', 'Se venció', 'Se dañó', 'Devolución', 'Otro'] as const

/**
 * Registrar merma en un toque.
 *
 * En cocina la pérdida se piensa en platos («se cayó una bandeja»), no en
 * gramos. Pedir que se anote cada ingrediente por separado es justo lo que hace
 * que la merma no se anote nunca; por eso el modo por defecto es el plato, que
 * descuenta su receta entera.
 */
export default function FormMerma({
  productos,
  ingredientes,
  moneda,
  onCerrar,
  onGuardado,
}: {
  /** Solo los que tienen receta: sin ella no hay nada que descontar. */
  productos: Producto[]
  ingredientes: Ingrediente[]
  moneda: string
  onCerrar: () => void
  onGuardado: () => void
}) {
  const [modo, setModo] = useState<Modo>(productos.length > 0 ? 'plato' : 'ingrediente')
  const [productoId, setProductoId] = useState<number | ''>(productos[0]?.id ?? '')
  const [ingredienteId, setIngredienteId] = useState<number | ''>(ingredientes[0]?.id ?? '')
  const [platos, setPlatos] = useState(1)
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState<(typeof MOTIVOS)[number]>('Se cayó')
  const [otro, setOtro] = useState('')

  // El costo por plato sale de la receta: lo que de verdad se pierde.
  const receta = useQuery({
    queryKey: ['receta', productoId],
    queryFn: () => gestionInventario.receta(Number(productoId)),
    enabled: modo === 'plato' && productoId !== '',
  })

  const ingrediente = ingredientes.find((i) => i.id === ingredienteId)
  const valor = Number(cantidad || 0)
  const razon = motivo === 'Otro' ? otro.trim() || 'Otro' : motivo

  const costo =
    modo === 'plato'
      ? receta.data
        ? receta.data.calculated_cost * platos
        : null
      : ingrediente
        ? valor * Number(ingrediente.cost_per_unit)
        : null

  const guardar = useMutation({
    mutationFn: () =>
      modo === 'plato'
        ? gestionInventario.mermaPlato(Number(productoId), { quantity: platos, reason: razon })
        : gestionInventario.movimiento(Number(ingredienteId), {
            type: 'waste',
            quantity: valor,
            reason: razon,
          }),
    onSuccess: onGuardado,
  })

  const fallo = guardar.isError ? interpretarError(guardar.error) : null
  const valido = modo === 'plato' ? productoId !== '' && platos >= 1 : ingredienteId !== '' && valor > 0

  return (
    <Hoja
      titulo="Registrar merma"
      bajada="Lo que se perdió sin venderse. Descuenta del stock y suma a la merma del mes."
      onCerrar={onCerrar}
      pie={
        <div className="flex gap-2">
          <BotonSecundario onClick={onCerrar} className="flex-1">
            Cancelar
          </BotonSecundario>
          <BotonPrimario
            onClick={() => guardar.mutate()}
            disabled={!valido || guardar.isPending}
            className="flex-[2]"
          >
            {guardar.isPending ? 'Registrando…' : 'Registrar merma'}
          </BotonPrimario>
        </div>
      }
    >
      <Campo etiqueta="¿Qué se perdió?">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Qué se perdió">
          {(
            [
              ['plato', 'Un plato', 'Descuenta su receta entera'],
              ['ingrediente', 'Un ingrediente', 'Lo que se dañó en bodega'],
            ] as const
          ).map(([clave, texto, explica]) => (
            <button
              key={clave}
              role="radio"
              aria-checked={modo === clave}
              disabled={clave === 'plato' && productos.length === 0}
              onClick={() => setModo(clave)}
              className={`min-h-14 rounded-xl px-3 py-2 text-left text-sm font-semibold transition
                          disabled:opacity-40 ${
                            modo === clave
                              ? 'bg-marca-600 text-white'
                              : 'bg-piedra-100 text-piedra-700 hover:bg-piedra-200'
                          }`}
            >
              {texto}
              <span
                className={`block text-xs font-normal ${modo === clave ? 'text-white' : 'text-piedra-600'}`}
              >
                {clave === 'plato' && productos.length === 0 ? 'Ningún plato tiene receta' : explica}
              </span>
            </button>
          ))}
        </div>
      </Campo>

      {modo === 'plato' ? (
        <>
          <Campo etiqueta="Plato">
            <select
              value={productoId}
              onChange={(e) => setProductoId(Number(e.target.value))}
              className={claseEntrada}
            >
              {productos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Campo>

          <Campo etiqueta="¿Cuántos?">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setPlatos((n) => Math.max(1, n - 1))}
                disabled={platos <= 1}
                aria-label="Uno menos"
                className="size-12 rounded-xl bg-piedra-100 text-xl font-bold text-piedra-700
                           hover:bg-piedra-200 disabled:opacity-40"
              >
                −
              </button>
              <span className="cifras w-12 text-center text-2xl font-bold text-piedra-900" aria-live="polite">
                {platos}
              </span>
              <button
                onClick={() => setPlatos((n) => Math.min(500, n + 1))}
                aria-label="Uno más"
                className="size-12 rounded-xl bg-piedra-100 text-xl font-bold text-piedra-700 hover:bg-piedra-200"
              >
                +
              </button>
            </div>
          </Campo>
        </>
      ) : (
        <>
          <Campo etiqueta="Ingrediente">
            <select
              value={ingredienteId}
              onChange={(e) => setIngredienteId(Number(e.target.value))}
              className={claseEntrada}
            >
              {ingredientes.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · hay {Number(i.stock)} {i.unit}
                </option>
              ))}
            </select>
          </Campo>

          <Campo etiqueta="¿Cuánto se perdió?" ayuda={ingrediente ? `en ${ingrediente.unit}` : undefined}>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              placeholder="0"
              className={`${claseEntrada} cifras text-right text-2xl font-bold`}
            />
          </Campo>
        </>
      )}

      <Campo etiqueta="¿Por qué?">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Motivo">
          {MOTIVOS.map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={motivo === m}
              onClick={() => setMotivo(m)}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold transition ${
                motivo === m
                  ? 'bg-marca-600 text-white'
                  : 'bg-piedra-100 text-piedra-700 hover:bg-piedra-200'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        {motivo === 'Otro' && (
          <input
            value={otro}
            onChange={(e) => setOtro(e.target.value.slice(0, 60))}
            placeholder="Cuéntalo en pocas palabras"
            aria-label="Otro motivo"
            className={`${claseEntrada} mt-2`}
          />
        )}
      </Campo>

      {costo !== null && costo > 0 && (
        <div className="mb-4 flex items-center justify-between rounded-xl bg-cancelado-suave px-4 py-3">
          <span className="text-sm font-medium text-cancelado">Se pierden, a costo</span>
          <span className="cifras text-xl font-bold text-cancelado">{dinero(costo, moneda)}</span>
        </div>
      )}

      {fallo && <AvisoError mensaje={fallo.mensaje} esLimite={fallo.esLimite || fallo.esPlan} />}
    </Hoja>
  )
}
