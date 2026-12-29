import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { interpretarError } from '../../api/client'
import { gestionCartaFoto } from '../../api/gestion'
import type { BorradorCarta, UsoCartaFoto } from '../../api/tipos'
import { AvisoError, BotonPrimario, BotonSecundario, claseEntrada } from '../../components/ui'
import { CARTA_FOTO_ACTIVA } from '../../lib/cartaFoto'
import { dinero } from '../../lib/formato'
import { useSesion } from '../auth/SesionContext'

type Plato = {
  id: string
  incluir: boolean
  nombre: string
  precio: string
  descripcion: string
  existe: boolean
}

type Seccion = { id: string; nombre: string; existe: boolean; platos: Plato[] }

/** Lo que se manda: el lado largo de la foto. El servidor la reduce otra vez. */
const LADO_SUBIDA = 2000

let siguiente = 0
const nuevoId = () => `l${++siguiente}`

/**
 * Carta desde foto.
 *
 * Claude lee la foto y devuelve un borrador que se corrige aquí; nada entra a
 * la carta hasta «Guardar». Se pueden leer varias páginas seguidas: cada una
 * se suma al mismo borrador, juntando las secciones que se llaman igual.
 *
 * Los platos que ya están en la carta salen sin marcar, para no duplicarlos
 * sin querer, y uno sin precio no se puede guardar: la caja cobraría cero.
 */
export default function CartaDesdeFoto() {
  const { sesion, tienePlan } = useSesion()
  const moneda = sesion?.restaurante.currency ?? 'COP'
  const clienteQuery = useQueryClient()
  const idEntrada = useId()

  const [secciones, setSecciones] = useState<Seccion[]>([])
  const [error, setError] = useState<string | null>(null)
  const [vista, setVista] = useState<string | null>(null)
  const [hecho, setHecho] = useState<{ platos: number; categorias: number } | null>(null)

  const conPlan = tienePlan('menu_import')

  const uso = useQuery({
    queryKey: ['carta-foto-uso'],
    queryFn: gestionCartaFoto.uso,
    enabled: conPlan && CARTA_FOTO_ACTIVA,
  })

  const leer = useMutation({
    mutationFn: async (archivo: File) => gestionCartaFoto.leer(await reducir(archivo)),
    onSuccess: (r) => {
      setError(null)
      setSecciones((actual) => sumar(actual, r.categories))
      clienteQuery.setQueryData(['carta-foto-uso'], r.usage)
    },
    onError: (e) => {
      setError(interpretarError(e).mensaje)
      clienteQuery.invalidateQueries({ queryKey: ['carta-foto-uso'] })
    },
    onSettled: () => setVista(null),
  })

  const guardar = useMutation({
    mutationFn: () =>
      gestionCartaFoto.guardar(
        secciones
          .map((s) => ({
            name: s.nombre.trim(),
            products: s.platos
              .filter((p) => p.incluir)
              .map((p) => ({
                name: p.nombre.trim(),
                description: p.descripcion.trim() || null,
                price: Number(p.precio),
              })),
          }))
          .filter((s) => s.products.length > 0),
      ),
    onSuccess: (r) => {
      setError(null)
      setSecciones([])
      setHecho({ platos: r.products_created, categorias: r.categories_created })
      clienteQuery.invalidateQueries({ queryKey: ['productos'] })
      clienteQuery.invalidateQueries({ queryKey: ['categorias'] })
    },
    onError: (e) => setError(interpretarError(e).mensaje),
  })

  const incluidos = secciones.flatMap((s) => s.platos.filter((p) => p.incluir))
  const sinPrecio = incluidos.filter((p) => !precioValido(p.precio)).length
  const sinNombre =
    incluidos.filter((p) => !p.nombre.trim()).length +
    secciones.filter((s) => s.platos.some((p) => p.incluir) && !s.nombre.trim()).length

  function elegirFoto(archivo: File | undefined) {
    if (!archivo) return
    setHecho(null)
    setError(null)
    setVista(URL.createObjectURL(archivo))
    leer.mutate(archivo)
  }

  function cambiarPlato(seccion: string, plato: string, cambios: Partial<Plato>) {
    setSecciones((actual) =>
      actual.map((s) =>
        s.id !== seccion
          ? s
          : { ...s, platos: s.platos.map((p) => (p.id === plato ? { ...p, ...cambios } : p)) },
      ),
    )
  }

  // Apagada se anuncia y no deja subir nada: ver lib/cartaFoto.ts.
  if (!CARTA_FOTO_ACTIVA) return <Proximamente />

  if (!conPlan) {
    return (
      <div className="mx-auto max-w-2xl p-4 lg:p-6">
        <Volver />
        <h1 className="text-2xl font-bold text-piedra-900">Carta desde foto</h1>
        <p className="mt-2 text-piedra-600">
          Toma una foto de tu carta y la convertimos en platos para tu menú. Viene con el plan Pro.
        </p>
        <Link
          to="/ajustes?seccion=plan"
          className="mt-4 inline-flex min-h-12 items-center rounded-[10px] bg-marca-600 px-4 font-display
                     font-bold text-white hover:bg-marca-700"
        >
          Ver los planes
        </Link>
      </div>
    )
  }

  const quedan = uso.data?.remaining ?? 0
  const puedeLeer = uso.data?.available && quedan > 0 && !leer.isPending

  return (
    <div className={`mx-auto max-w-3xl p-4 lg:p-6 ${secciones.length ? 'pb-44 lg:pb-32' : ''}`}>
      <Volver />

      <header className="mb-5">
        <h1 className="text-2xl font-bold text-piedra-900">Carta desde foto</h1>
        <p className="text-sm text-piedra-600">
          Toma una foto de tu carta y la pasamos a platos. Revisas todo antes de guardar.
        </p>
        {uso.data && <Contador uso={uso.data} />}
      </header>

      {error && (
        <div className="mb-4">
          <AvisoError mensaje={error} />
        </div>
      )}

      {hecho && (
        <div role="status" className="mb-5 rounded-2xl bg-listo-suave p-4 text-listo">
          <p className="font-semibold">
            {hecho.platos === 1 ? 'Se creó 1 plato' : `Se crearon ${hecho.platos} platos`}
            {hecho.categorias > 0 &&
              (hecho.categorias === 1 ? ' y 1 categoría nueva' : ` y ${hecho.categorias} categorías nuevas`)}
            .
          </p>
          <p className="mt-1 text-sm">
            Quedan sin foto ni costo: añádelos desde{' '}
            {/* El área táctil crece con padding sin mover el texto: 44 px. */}
            <Link to="/menu" className="-my-3.5 inline-block py-3.5 font-semibold underline underline-offset-2">
              Menú
            </Link>{' '}
            cuando quieras.
          </p>
        </div>
      )}

      {leer.isPending ? (
        <Leyendo vista={vista} />
      ) : (
        uso.data?.available !== false && (
          <SubirFoto
            id={idEntrada}
            habilitado={Boolean(puedeLeer)}
            otraPagina={secciones.length > 0}
            onElegir={elegirFoto}
          />
        )
      )}

      {uso.data?.available === false && (
        <AvisoError mensaje="La lectura de cartas todavía no está activada en este servidor." />
      )}

      {secciones.length > 0 && (
        <section aria-label="Borrador de la carta" className="mt-6 flex flex-col gap-5">
          {secciones.map((s) => (
            <fieldset key={s.id} className="rounded-2xl border border-piedra-200 bg-white p-4">
              <legend className="sr-only">Sección {s.nombre}</legend>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-piedra-800">Categoría</span>
                <input
                  value={s.nombre}
                  onChange={(e) =>
                    setSecciones((a) => a.map((x) => (x.id === s.id ? { ...x, nombre: e.target.value } : x)))
                  }
                  className={`${claseEntrada} font-semibold`}
                />
              </label>
              {s.existe && (
                <p className="mt-1.5 text-sm text-piedra-600">Ya la tienes: los platos se suman a ella.</p>
              )}

              <ul className="mt-4 flex flex-col divide-y divide-piedra-200">
                {s.platos.map((p) => (
                  <FilaPlato key={p.id} plato={p} moneda={moneda} onCambio={(c) => cambiarPlato(s.id, p.id, c)} />
                ))}
              </ul>
            </fieldset>
          ))}
        </section>
      )}

      {secciones.length > 0 && (
        <footer
          className="fixed inset-x-0 bottom-16 z-30 border-t border-piedra-200 bg-white/95 p-4 backdrop-blur
                     lg:bottom-0 lg:left-60"
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-2 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm text-piedra-700" aria-live="polite">
              {sinPrecio > 0
                ? `Falta el precio en ${sinPrecio === 1 ? '1 plato' : `${sinPrecio} platos`}.`
                : sinNombre > 0
                  ? 'Hay platos o categorías sin nombre.'
                  : incluidos.length === 0
                    ? 'Marca los platos que quieras guardar.'
                    : `${incluidos.length === 1 ? '1 plato listo' : `${incluidos.length} platos listos`} para guardar.`}
            </p>
            <div className="flex gap-2">
              <BotonSecundario
                className="flex-1 sm:flex-none"
                onClick={() => confirm('¿Descartar el borrador?') && setSecciones([])}
              >
                Descartar
              </BotonSecundario>
              <BotonPrimario
                className="flex-[2] sm:flex-none"
                disabled={incluidos.length === 0 || sinPrecio > 0 || sinNombre > 0 || guardar.isPending}
                onClick={() => guardar.mutate()}
              >
                {guardar.isPending ? 'Guardando…' : `Guardar ${incluidos.length || ''}`.trim()}
              </BotonPrimario>
            </div>
          </div>
        </footer>
      )}
    </div>
  )
}

function Proximamente() {
  return (
    <div className="mx-auto max-w-2xl p-4 lg:p-6">
      <Volver />
      <h1 className="text-2xl font-bold text-piedra-900">Carta desde foto</h1>
      <p className="mt-2 text-piedra-600">
        Toma una foto de tu carta y la convertimos en platos para tu menú, para que no tengas que escribirlos uno
        por uno. Revisas todo antes de guardar.
      </p>
      <div role="status" className="mt-5 rounded-2xl border border-piedra-200 bg-white p-4">
        <p className="font-display font-bold text-piedra-900">Próximamente</p>
        <p className="mt-1 text-sm text-piedra-600">
          Estamos terminando de prepararla. Mientras tanto, crea tus platos desde{' '}
          {/* El área táctil crece con padding sin mover el texto: 44 px. */}
          <Link to="/menu" className="-my-3.5 inline-block py-3.5 font-semibold text-piedra-800 underline underline-offset-2">
            Menú
          </Link>
          .
        </p>
      </div>
    </div>
  )
}

function Volver() {
  return (
    <Link
      to="/menu"
      className="-ml-2 mb-2 inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold
                 text-marca-700 hover:bg-marca-50"
    >
      ← Menú
    </Link>
  )
}

function Contador({ uso }: { uso: UsoCartaFoto }) {
  return (
    <p className="cifras mt-2 inline-flex rounded-full bg-piedra-100 px-3 py-1 text-sm text-piedra-700">
      {uso.remaining === 0
        ? `Usaste las ${uso.limit} lecturas de este mes`
        : `Te quedan ${uso.remaining} de ${uso.limit} lecturas este mes`}
    </p>
  )
}

function SubirFoto({
  id,
  habilitado,
  otraPagina,
  onElegir,
}: {
  id: string
  habilitado: boolean
  otraPagina: boolean
  onElegir: (f: File | undefined) => void
}) {
  return (
    <div
      className={`rounded-2xl border-2 border-dashed p-5 text-center ${
        habilitado ? 'border-marca-300 bg-marca-50/50' : 'border-piedra-200 bg-piedra-50'
      }`}
    >
      <label
        htmlFor={id}
        className={`inline-flex min-h-12 items-center justify-center rounded-[10px] px-5 font-display font-bold
                    transition ${
                      habilitado
                        ? 'cursor-pointer bg-marca-600 text-white hover:bg-marca-700 focus-within:outline-2'
                        : 'cursor-not-allowed bg-piedra-200 text-piedra-600'
                    }`}
      >
        {otraPagina ? 'Añadir otra página' : 'Tomar o elegir una foto'}
      </label>
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={!habilitado}
        className="sr-only"
        onChange={(e) => {
          onElegir(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <p className="mx-auto mt-3 max-w-sm text-sm text-piedra-600">
        Una página por foto, de frente y con buena luz. Si la carta tiene varias páginas, léelas una tras
        otra: se suman al mismo borrador.
      </p>
    </div>
  )
}

function Leyendo({ vista }: { vista: string | null }) {
  return (
    <div role="status" className="flex items-center gap-4 rounded-2xl border border-piedra-200 bg-white p-4">
      {vista && (
        <img src={vista} alt="" className="h-20 w-16 shrink-0 rounded-lg object-cover ring-1 ring-piedra-200" />
      )}
      <div>
        <p className="font-semibold text-piedra-900">Leyendo tu carta…</p>
        <p className="text-sm text-piedra-600">Puede tardar un minuto. No cierres esta pantalla.</p>
      </div>
      <span
        aria-hidden
        className="ml-auto size-6 shrink-0 animate-spin rounded-full border-2 border-piedra-200 border-t-marca-600
                   motion-reduce:animate-none"
      />
    </div>
  )
}

function FilaPlato({
  plato,
  moneda,
  onCambio,
}: {
  plato: Plato
  moneda: string
  onCambio: (c: Partial<Plato>) => void
}) {
  const id = useId()
  const faltaPrecio = plato.incluir && !precioValido(plato.precio)

  return (
    // Desmarcado se distingue por el fondo, no por opacidad: con opacity-60 el
    // texto quedaba por debajo de AA.
    <li className={`-mx-2 flex gap-3 rounded-xl px-2 py-3 ${plato.incluir ? '' : 'bg-piedra-100'}`}>
      <label className="-m-2 flex size-11 shrink-0 cursor-pointer items-center justify-center p-2">
        <input
          type="checkbox"
          checked={plato.incluir}
          onChange={(e) => onCambio({ incluir: e.target.checked })}
          className="size-5 accent-marca-600"
          aria-label={`Incluir ${plato.nombre || 'este plato'}`}
        />
      </label>

      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_9rem]">
        <input
          value={plato.nombre}
          onChange={(e) => onCambio({ nombre: e.target.value })}
          aria-label="Nombre del plato"
          className={claseEntrada}
        />
        <div>
          <input
            id={`${id}-precio`}
            value={plato.precio}
            // Solo cifras: el dinero va sin decimales en toda la app, y «9.500»
            // leído como número serían nueve pesos y medio.
            onChange={(e) => onCambio({ precio: e.target.value.replace(/\D/g, '') })}
            inputMode="numeric"
            placeholder="Precio"
            aria-label="Precio"
            aria-invalid={faltaPrecio}
            aria-describedby={faltaPrecio ? `${id}-falta` : undefined}
            className={`${claseEntrada} cifras ${faltaPrecio ? 'border-cancelado' : ''}`}
          />
          {faltaPrecio ? (
            <span id={`${id}-falta`} className="mt-1 block text-sm text-cancelado">
              Falta el precio
            </span>
          ) : (
            precioValido(plato.precio) && (
              <span className="cifras mt-1 block text-sm text-piedra-600">{dinero(plato.precio, moneda)}</span>
            )
          )}
        </div>
        <textarea
          value={plato.descripcion}
          onChange={(e) => onCambio({ descripcion: e.target.value })}
          aria-label="Descripción"
          placeholder="Descripción (opcional)"
          rows={2}
          className={`${claseEntrada} py-2.5 sm:col-span-2`}
        />
        {plato.existe && (
          <p className="text-sm text-piedra-600 sm:col-span-2">
            Ya tienes un plato con este nombre: márcalo solo si es otro.
          </p>
        )}
      </div>
    </li>
  )
}

function precioValido(precio: string): boolean {
  return /^\d+$/.test(precio)
}

/** Suma una página al borrador: las secciones con el mismo nombre se juntan. */
function sumar(actual: Seccion[], nuevas: BorradorCarta): Seccion[] {
  const resultado = actual.map((s) => ({ ...s, platos: [...s.platos] }))
  const clave = (n: string) => n.trim().toLowerCase()

  for (const c of nuevas) {
    const platos: Plato[] = c.products.map((p) => ({
      id: nuevoId(),
      incluir: !p.exists,
      nombre: p.name,
      precio: p.price === null ? '' : String(Math.round(p.price)),
      descripcion: p.description ?? '',
      existe: p.exists,
    }))

    const misma = resultado.find((s) => clave(s.nombre) === clave(c.name))
    if (misma) misma.platos.push(...platos)
    else resultado.push({ id: nuevoId(), nombre: c.name, existe: c.exists, platos })
  }

  return resultado
}

/**
 * Reduce la foto en el móvil antes de subirla: una foto de 12 MP pesa 5 MB y
 * por datos móviles tarda; a 2000 px sobra para leer la carta. Si el
 * navegador no puede (formatos raros), se sube tal cual y el servidor decide.
 */
async function reducir(archivo: File): Promise<Blob> {
  try {
    const mapa = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
    const escala = Math.min(1, LADO_SUBIDA / Math.max(mapa.width, mapa.height))
    const lienzo = document.createElement('canvas')
    lienzo.width = Math.round(mapa.width * escala)
    lienzo.height = Math.round(mapa.height * escala)
    lienzo.getContext('2d')?.drawImage(mapa, 0, 0, lienzo.width, lienzo.height)
    mapa.close()

    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.88))
    return blob ?? archivo
  } catch {
    return archivo
  }
}
