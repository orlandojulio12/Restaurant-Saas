import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { interpretarError } from '../../api/client'
import {
  claveDeLinea,
  menuApi,
  precioLinea,
  totalCarrito,
  type LineaCarrito,
} from '../../api/pedidos'
import type { Adicional, Categoria, Pedido, Producto, TipoPedido } from '../../api/tipos'
import { CLAVE_COLA, nuevoUuid, type PedidoEnCola } from '../../lib/colaPedidos'
import { useEnLinea } from '../../lib/useEnLinea'
import { esAgotado } from '../../lib/conexion'
import { publico } from '../publico/clientePublico'
import { dinero, TIPOS } from '../../lib/formato'
import { useSesion } from '../auth/SesionContext'
import FotoProducto from '../../components/FotoProducto'
import HojaAdicionales, { Contador } from './HojaAdicionales'

/**
 * Alta de pedido.
 *
 * La medida de si esto está bien hecho es cuántos toques cuesta un pedido
 * típico. Por eso un producto sin adicionales entra de un solo toque, y la
 * hoja de opciones solo aparece cuando de verdad hay algo que elegir.
 */
export default function NuevoPedido() {
  const { sesion } = useSesion()
  const moneda = sesion?.restaurante.currency ?? 'COP'
  const navegar = useNavigate()
  const clienteQuery = useQueryClient()
  const [params] = useSearchParams()

  const mesaInicial = params.get('mesa')

  const [tipo, setTipo] = useState<TipoPedido>(mesaInicial ? 'dine_in' : 'dine_in')
  const [mesaId, setMesaId] = useState<number | null>(mesaInicial ? Number(mesaInicial) : null)
  const [direccion, setDireccion] = useState('')
  const [categoriaId, setCategoriaId] = useState<number | 'todas'>('todas')
  const [busqueda, setBusqueda] = useState('')
  const [carrito, setCarrito] = useState<LineaCarrito[]>([])
  const [configurando, setConfigurando] = useState<Producto | null>(null)
  const [carritoAbierto, setCarritoAbierto] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: categorias = [] } = useQuery({
    queryKey: ['categorias'],
    queryFn: menuApi.categorias,
  })
  const { data: productos = [], isLoading } = useQuery({
    queryKey: ['productos'],
    queryFn: menuApi.productos,
  })
  const { data: mesas = [] } = useQuery({ queryKey: ['mesas'], queryFn: menuApi.mesas })

  // Pedido cruzado. En una mesa compartida, si el lote deja que los meseros
  // tomen pedidos de cualquier local, se elige para cuál: el pedido es de ese
  // local (su cocina y su caja) y su carta sale de la pública, que ya existe.
  const lote = sesion?.restaurante.food_court ?? null
  const enMesaCompartida =
    tipo === 'dine_in' && Boolean(lote) && Boolean(mesas.find((m) => m.id === mesaId)?.shared)
  const [localDestino, setLocalDestino] = useState<string | null>(null)

  const { data: datosLote } = useQuery({
    queryKey: ['lote-publico', lote?.slug, 'personal'],
    queryFn: async () =>
      (
        await publico.get<{ staff_cross_orders: boolean; locals: { name: string; slug: string }[] }>(
          `/lote/${lote?.slug}`,
        )
      ).data,
    enabled: enMesaCompartida,
  })

  const otrosLocales =
    enMesaCompartida && datosLote?.staff_cross_orders
      ? datosLote.locals.filter((l) => l.slug !== sesion?.restaurante.slug)
      : []
  const destino = otrosLocales.find((l) => l.slug === localDestino) ?? null

  const { data: cartaAjena, isLoading: cargandoAjena } = useQuery({
    queryKey: ['carta-ajena', destino?.slug],
    queryFn: async () => cartaComoMenu((await publico.get<CartaPublica>(`/menu/${destino?.slug}`)).data),
    enabled: Boolean(destino),
  })

  const categoriasVista = destino ? (cartaAjena?.categorias ?? []) : categorias
  const productosVista = destino ? (cartaAjena?.productos ?? []) : productos

  function elegirLocal(slug: string | null) {
    if (slug === (destino?.slug ?? null)) return
    // Los platos de un local no valen en la cocina de otro.
    setCarrito([])
    setCategoriaId('todas')
    setLocalDestino(slug)
  }

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()

    return productosVista.filter(
      (p) =>
        (categoriaId === 'todas' || p.category_id === categoriaId) &&
        (!texto || p.name.toLowerCase().includes(texto)),
    )
  }, [productosVista, categoriaId, busqueda])

  // Va por la cola de pedidos (`lib/colaPedidos.ts`): con señal se envía en
  // el acto; sin ella se guarda en el móvil y sale solo al volver. La función
  // la pone el cliente, no este componente, para poder reanudarla tras
  // recargar o apagar el móvil.
  const enLinea = useEnLinea()
  const crear = useMutation<Pedido, unknown, PedidoEnCola>({ mutationKey: CLAVE_COLA })

  function enviar() {
    setError(null)
    const numeroMesa = mesas.find((m) => m.id === mesaId)?.number
    const pedido: PedidoEnCola = {
      type: tipo,
      table_id: tipo === 'dine_in' ? mesaId : null,
      delivery_address: tipo === 'delivery' ? direccion : null,
      restaurant_slug: destino?.slug ?? null,
      client_uuid: nuevoUuid(),
      items: carrito.map((l) => ({
        product_id: l.producto.id,
        quantity: l.cantidad,
        notes: l.notas || null,
        additionals: l.adicionales.map((a) => a.id),
      })),
      resumen: {
        destino:
          (tipo === 'dine_in' && numeroMesa ? `Mesa ${numeroMesa}` : TIPOS[tipo]) +
          (destino ? ` · ${destino.name}` : ''),
        unidades,
        total,
      },
    }

    crear.mutate(pedido, {
      // Un pedido de otro local no se puede abrir desde aquí: es de su panel.
      onSuccess: (creado) => navegar(destino ? '/mesas' : `/pedidos/${creado.id}`, { replace: true }),
      onError: (e) => {
        // Se muestra aquí con el carrito a mano para corregirlo: no hace falta
        // que además quede en la lista de «no se pudieron enviar».
        setError(interpretarError(e).mensaje)
        // Que el plato salga «Agotado» en la carta del panel.
        if (esAgotado(e)) {
          clienteQuery.invalidateQueries({ queryKey: ['productos'] })
          clienteQuery.invalidateQueries({ queryKey: ['carta-ajena'] })
        }
        clienteQuery
          .getMutationCache()
          .findAll({ mutationKey: CLAVE_COLA, predicate: (m) => m.state.variables === pedido })
          .forEach((m) => clienteQuery.getMutationCache().remove(m))
      },
    })
  }

  // Sin señal el pedido queda en cola: se vuelve a la sala, donde el aviso
  // dice que espera, en vez de dejar al mesero mirando «Enviando…».
  useEffect(() => {
    if (crear.isPaused) navegar('/mesas', { replace: true })
  }, [crear.isPaused, navegar])

  function agregar(producto: Producto, adicionales: Adicional[], notas: string, cantidad: number) {
    const clave = claveDeLinea(
      producto.id,
      adicionales.map((a) => a.id),
      notas,
    )

    setCarrito((previo) => {
      const existente = previo.find((l) => l.clave === clave)

      // La misma combinación exacta suma cantidad en vez de repetir línea.
      if (existente) {
        return previo.map((l) =>
          l.clave === clave ? { ...l, cantidad: l.cantidad + cantidad } : l,
        )
      }

      return [
        ...previo,
        {
          clave,
          producto,
          cantidad,
          notas,
          adicionales: adicionales.map((a) => ({
            id: a.id,
            name: a.name,
            extra_price: Number(a.extra_price),
          })),
        },
      ]
    })

    setConfigurando(null)
  }

  function tocarProducto(producto: Producto) {
    const tieneOpciones = (producto.additional_groups ?? []).some(
      (g) => g.additionals.filter((a) => a.is_available).length > 0,
    )

    // Un toque si no hay nada que elegir; hoja de opciones si lo hay.
    tieneOpciones ? setConfigurando(producto) : agregar(producto, [], '', 1)
  }

  const total = totalCarrito(carrito)
  const unidades = carrito.reduce((s, l) => s + l.cantidad, 0)

  const listo =
    carrito.length > 0 &&
    (tipo !== 'dine_in' || mesaId !== null) &&
    (tipo !== 'delivery' || direccion.trim().length > 4)

  return (
    <div className="lg:flex lg:h-dvh lg:overflow-hidden">
      {/* Menú */}
      <div className="flex-1 overflow-y-auto p-4 pb-40 lg:p-6 lg:pb-6">
        <h1 className="mb-4 text-2xl font-bold text-piedra-900">Nuevo pedido</h1>

        <DestinoPedido
          tipo={tipo}
          onTipo={setTipo}
          mesas={mesas}
          mesaId={mesaId}
          onMesa={setMesaId}
          direccion={direccion}
          onDireccion={setDireccion}
        />

        {otrosLocales.length > 0 && (
          <fieldset className="mb-4 rounded-2xl border border-piedra-200 bg-white p-3">
            <legend className="px-1 text-sm font-semibold text-piedra-800">¿Para qué local?</legend>
            <div className="flex flex-wrap gap-2">
              {[{ slug: null, name: sesion?.restaurante.name ?? 'Este local' }, ...otrosLocales].map(
                (l) => {
                  const activo = (destino?.slug ?? null) === l.slug
                  return (
                    <button
                      key={l.slug ?? 'propio'}
                      type="button"
                      aria-pressed={activo}
                      onClick={() => elegirLocal(l.slug)}
                      className={`min-h-11 rounded-xl px-4 text-sm font-semibold transition ${
                        activo
                          ? 'bg-marca-600 text-white'
                          : 'bg-piedra-100 text-piedra-700 hover:bg-piedra-200'
                      }`}
                    >
                      {l.name}
                    </button>
                  )
                },
              )}
            </div>
            {destino && (
              <p className="mt-2 text-sm text-piedra-600">
                Lo prepara y lo cobra {destino.name}. La nota dice que lo tomaste tú.
              </p>
            )}
          </fieldset>
        )}

        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar en el menú…"
          className="mb-3 min-h-12 w-full rounded-xl border border-piedra-300 px-4
                     focus:border-marca-500 focus:outline-none"
        />

        <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
          <Pestana activa={categoriaId === 'todas'} onClick={() => setCategoriaId('todas')}>
            Todo
          </Pestana>
          {categoriasVista.map((c) => (
            <Pestana
              key={c.id}
              activa={categoriaId === c.id}
              onClick={() => setCategoriaId(c.id)}
            >
              {c.name}
            </Pestana>
          ))}
        </div>

        {isLoading || (destino && cargandoAjena) ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-piedra-200" />
            ))}
          </div>
        ) : visibles.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-piedra-300 p-8 text-center
                        text-sm text-piedra-500">
            No hay productos que coincidan.
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {visibles.map((p) => (
              <li key={p.id}>
                <BotonProducto producto={p} moneda={moneda} onClick={() => tocarProducto(p)} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Carrito: panel fijo en escritorio, hoja inferior en móvil */}
      <aside
        className={`border-piedra-200 bg-white lg:flex lg:w-96 lg:flex-col lg:border-l
                    ${carritoAbierto ? 'fixed inset-0 z-40 flex flex-col' : 'hidden'}`}
      >
        <header className="flex items-center justify-between border-b border-piedra-200 px-5 py-4">
          <h2 className="font-bold text-piedra-900">
            Pedido {unidades > 0 && <span className="cifras text-piedra-500">({unidades})</span>}
          </h2>
          <button
            onClick={() => setCarritoAbierto(false)}
            className="text-sm font-medium text-piedra-500 lg:hidden"
          >
            Cerrar
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {carrito.length === 0 ? (
            <p className="mt-8 text-center text-sm text-piedra-500">
              Toca un producto para empezar.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {carrito.map((linea) => (
                <li key={linea.clave} className="rounded-xl border border-piedra-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-piedra-900">{linea.producto.name}</p>
                      {linea.adicionales.length > 0 && (
                        <p className="text-xs text-piedra-500">
                          {linea.adicionales.map((a) => a.name).join(', ')}
                        </p>
                      )}
                      {linea.notas && (
                        <p className="mt-0.5 text-xs italic text-pendiente">
                          {linea.notas}
                        </p>
                      )}
                    </div>
                    <span className="cifras shrink-0 font-semibold text-piedra-900">
                      {dinero(precioLinea(linea), moneda)}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between">
                    <Contador
                      valor={linea.cantidad}
                      onCambio={(v) =>
                        setCarrito((p) =>
                          p.map((l) => (l.clave === linea.clave ? { ...l, cantidad: v } : l)),
                        )
                      }
                    />
                    <button
                      onClick={() =>
                        setCarrito((p) => p.filter((l) => l.clave !== linea.clave))
                      }
                      className="px-2 py-1 text-sm font-medium text-cancelado"
                    >
                      Quitar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="border-t border-piedra-200 p-4">
          {error && (
            <p
              role="alert"
              className="mb-3 rounded-lg bg-cancelado-suave px-3 py-2 text-sm
                         text-cancelado"
            >
              {error}
            </p>
          )}

          <div className="mb-3 flex items-center justify-between">
            <span className="font-semibold text-piedra-700">Total</span>
            <span className="cifras text-2xl font-bold text-piedra-900">
              {dinero(total, moneda)}
            </span>
          </div>

          <button
            onClick={enviar}
            disabled={!listo || crear.isPending}
            className="min-h-14 w-full rounded-xl bg-marca-600 text-base font-semibold text-white
                       transition hover:bg-marca-700 disabled:opacity-40"
          >
            {crear.isPending ? 'Enviando…' : enLinea ? 'Enviar a cocina' : 'Guardar y enviar al volver'}
          </button>

          {!listo && carrito.length > 0 && (
            <p className="mt-2 text-center text-xs text-piedra-500">
              {tipo === 'dine_in' ? 'Elige la mesa' : 'Escribe la dirección'} para continuar.
            </p>
          )}
        </footer>
      </aside>

      {/* Barra de resumen en móvil */}
      {!carritoAbierto && (
        <button
          onClick={() => setCarritoAbierto(true)}
          className="fixed inset-x-0 bottom-16 z-30 flex items-center justify-between
                     border-t border-piedra-200 bg-white px-5 py-3 lg:hidden"
        >
          <span className="text-sm font-medium text-piedra-600">
            {unidades === 0 ? 'Sin artículos' : `${unidades} artículo${unidades > 1 ? 's' : ''}`}
          </span>
          <span className="flex items-center gap-3">
            <span className="cifras text-lg font-bold text-piedra-900">
              {dinero(total, moneda)}
            </span>
            <span className="rounded-lg bg-marca-600 px-3 py-1.5 text-sm font-semibold text-white">
              Ver pedido
            </span>
          </span>
        </button>
      )}

      {configurando && (
        <HojaAdicionales
          producto={configurando}
          moneda={moneda}
          onCancelar={() => setConfigurando(null)}
          onAgregar={(adicionales, notas, cantidad) =>
            agregar(configurando, adicionales, notas, cantidad)
          }
        />
      )}
    </div>
  )
}

function DestinoPedido({
  tipo,
  onTipo,
  mesas,
  mesaId,
  onMesa,
  direccion,
  onDireccion,
}: {
  tipo: TipoPedido
  onTipo: (t: TipoPedido) => void
  mesas: { id: number; number: string; status: string }[]
  mesaId: number | null
  onMesa: (id: number | null) => void
  direccion: string
  onDireccion: (v: string) => void
}) {
  return (
    <div className="mb-4 rounded-2xl border border-piedra-200 bg-white p-3">
      <div className="mb-3 flex gap-2">
        {(['dine_in', 'counter', 'delivery'] as TipoPedido[]).map((t) => (
          <button
            key={t}
            onClick={() => onTipo(t)}
            className={`min-h-11 flex-1 rounded-xl text-sm font-semibold transition ${
              tipo === t
                ? 'bg-marca-600 text-white'
                : 'bg-piedra-100 text-piedra-600 hover:bg-piedra-200'
            }`}
          >
            {TIPOS[t]}
          </button>
        ))}
      </div>

      {tipo === 'dine_in' && (
        <select
          value={mesaId ?? ''}
          onChange={(e) => onMesa(e.target.value ? Number(e.target.value) : null)}
          className="min-h-12 w-full rounded-xl border border-piedra-300 px-3
                     focus:border-marca-500 focus:outline-none"
        >
          <option value="">Elige la mesa…</option>
          {mesas.map((m) => (
            <option key={m.id} value={m.id}>
              Mesa {m.number}
              {m.status === 'occupied' ? ' · ocupada' : ''}
            </option>
          ))}
        </select>
      )}

      {tipo === 'delivery' && (
        <input
          value={direccion}
          onChange={(e) => onDireccion(e.target.value)}
          placeholder="Dirección de entrega"
          className="min-h-12 w-full rounded-xl border border-piedra-300 px-3.5
                     focus:border-marca-500 focus:outline-none"
        />
      )}
    </div>
  )
}

function Pestana({
  activa,
  onClick,
  children,
}: {
  activa: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition ${
        activa ? 'bg-piedra-900 text-white' : 'bg-piedra-100 text-piedra-600 hover:bg-piedra-200'
      }`}
    >
      {children}
    </button>
  )
}

function BotonProducto({
  producto,
  moneda,
  onClick,
}: {
  producto: Producto
  moneda: string
  onClick: () => void
}) {
  const agotado = !producto.is_available

  return (
    <button
      onClick={onClick}
      disabled={agotado}
      className={`alzado flex w-full flex-col overflow-hidden rounded-2xl border bg-white
                  text-left ${
                    agotado
                      ? 'cursor-not-allowed border-piedra-200 opacity-50'
                      : 'border-piedra-200 hover:border-marca-400'
                  }`}
    >
      {/* La foto ocupa la mitad de la tarjeta: en plena sala se reconoce el
          plato por la imagen mucho antes que por el nombre. */}
      <span className="relative block">
        <FotoProducto
          nombre={producto.name}
          url={producto.image_url}
          redondeo="rounded-none"
          className="h-24 w-full text-3xl sm:h-28"
        />

        {agotado && (
          <span
            className="absolute inset-x-0 bottom-0 bg-piedra-900/80 py-1 text-center text-xs
                       font-bold text-white"
          >
            Agotado
          </span>
        )}
      </span>

      <span className="flex flex-1 flex-col justify-between gap-1 p-2.5">
        <span className="leading-snug font-semibold text-piedra-900">{producto.name}</span>

        <span className="flex items-baseline justify-between gap-2">
          <span className="cifras font-semibold text-piedra-700">
            {dinero(producto.price, moneda)}
          </span>
          {!agotado && (producto.additional_groups ?? []).length > 0 && (
            <span className="text-xs text-piedra-500">opciones</span>
          )}
        </span>
      </span>
    </button>
  )
}

/** Lo que devuelve `GET /menu/{slug}`, solo lo que hace falta para pedir. */
type CartaPublica = {
  categories: {
    id: number
    name: string
    image_url: string | null
    products: {
      id: number
      name: string
      description: string | null
      image_url: string | null
      price: string
      preparation_time: number
      additional_groups: {
        id: number
        name: string
        selection_type: 'single' | 'multiple'
        is_required: boolean
        additionals: { id: number; name: string; extra_price: string }[]
      }[]
    }[]
  }[]
}

/**
 * La carta pública de otro local con la forma del menú del panel. Solo trae lo
 * que está a la venta, así que todo sale disponible; el costo no se conoce ni
 * hace falta, porque el pedido lo valora el backend.
 */
function cartaComoMenu(carta: CartaPublica): { categorias: Categoria[]; productos: Producto[] } {
  return {
    categorias: carta.categories.map((c, i) => ({
      id: c.id,
      name: c.name,
      description: null,
      image_url: c.image_url,
      sort_order: i,
      is_active: true,
    })),
    productos: carta.categories.flatMap((c) =>
      c.products.map((p, i) => ({
        id: p.id,
        category_id: c.id,
        name: p.name,
        description: p.description,
        image_url: p.image_url,
        price: p.price,
        cost: '0',
        preparation_time: p.preparation_time,
        is_available: true,
        is_suggested: false,
        sort_order: i,
        additional_groups: p.additional_groups.map((g) => ({
          ...g,
          additionals: g.additionals.map((a) => ({ ...a, extra_price: Number(a.extra_price), is_available: true })),
        })),
      })),
    ),
  }
}
