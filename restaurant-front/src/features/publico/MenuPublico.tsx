import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { useTitulo } from '../../lib/useTitulo'
import FotoProducto from '../../components/FotoProducto'
import { useEnLinea } from '../../lib/useEnLinea'
import { dinero } from '../../lib/formato'
import { variablesDeCarta } from '../../lib/paleta'
import type { EstadoPedido, TipoAviso, TipoPedidoQr } from '../../api/tipos'
import { BotonesAviso, CodigoCompartir } from './AvisosMesa'
import { falloDeMesa, publico, textoDeFallo } from './clientePublico'
import { esAgotado } from '../../lib/conexion'
import CodigoMesa from './CodigoMesa'
import { useCodigoMesa } from './useCodigoMesa'

/**
 * La carta del QR.
 *
 * Es lo único que ve el cliente final y no se parece al panel: quien la abre no
 * ha iniciado sesión, no ha instalado nada, está sentado a una mesa con su
 * propio móvil y probablemente con mala señal. Ni barra de navegación, ni
 * roles, ni nada que aprender.
 *
 * Dos cosas la separan de una carta digital cualquiera.
 *
 * La primera es que la mesa es compartida. Cuatro personas escanean el mismo
 * adhesivo y cada una manda su pedido; sin ver lo que ya pidieron los demás,
 * piden dos veces la misma limonada y le preguntan al mesero si su plato entró.
 * Por eso la cuenta de la mesa está siempre presente abajo, se actualiza sola y
 * es el mismo sitio donde vive el carrito: dos barras compitiendo en un móvil
 * es una barra de más.
 *
 * La segunda es que esto es un SaaS: la carta tiene que ser del restaurante, no
 * del producto. El color que eligió el administrador manda sobre la paleta
 * entera (ver `lib/paleta.ts`) y su logo y su fachada encabezan la página. Sin
 * marca configurada cae en la paleta por defecto, que es lo correcto mientras
 * no hayan subido nada.
 */

/** Cada cuánto se vuelve a mirar lo que lleva pedido la mesa. */
const REFRESCO_MESA = 15_000

/**
 * Lo que la barra de categorías ocupa arriba, con un respiro.
 *
 * Son 49 px reales —`min-h-12` más el borde inferior—, y al saltar a una
 * sección el rótulo quedaba pegado justo debajo. Estos sirven de tope tanto
 * para el salto como para decidir qué sección se está mirando.
 */
const ALTO_BARRA = 56

type AdicionalPub = { id: number; name: string; extra_price: string }
type GrupoPub = {
  id: number
  name: string
  selection_type: 'single' | 'multiple'
  is_required: boolean
  additionals: AdicionalPub[]
}
type ProductoPub = {
  id: number
  name: string
  description: string | null
  image_url: string | null
  price: string
  preparation_time: number
  is_suggested: boolean
  additional_groups: GrupoPub[]
}
type MenuPub = {
  restaurant: {
    id: number
    name: string
    logo_url: string | null
    brand_color: string | null
    cover_url: string | null
    address: string | null
    currency: string
  }
  table: { id: number; number: string } | null
  table_code_required: boolean
  /** Menú exprés: la cocina va a tope y hoy faltan los platos lentos. */
  express?: boolean
  categories: { id: number; name: string; image_url: string | null; products: ProductoPub[] }[]
}

type RondaMesa = {
  id: number
  /** En una mesa de plazoleta, el local de esta ronda. */
  restaurant?: { name: string; slug: string } | null
  round: number
  status: EstadoPedido
  type: TipoPedidoQr
  diner_name: string | null
  total: string
  created_at: string
  items: {
    product_id: number | null
    additional_ids: number[]
    shared_parts: number | null
    is_share: boolean
    name: string
    quantity: number
    subtotal: string
    additionals: string[]
  }[]
}
/** Lo que le toca a un comensal. `diner_name` nulo = los pedidos sin nombre. */
type ComensalPub = {
  diner_name: string | null
  orders: number[]
  total: number
}

type EstadoMesaPub = {
  table: { id: number; number: string }
  call_type: TipoAviso | null
  orders: RondaMesa[]
  diners: ComensalPub[]
  total: number
}

/** Lo último que pidió este móvil en el restaurante, para repetirlo. */
type UltimoPedido = {
  items: { product_id: number; quantity: number; additional_ids: number[] }[]
  at: string
}

type Linea = {
  clave: string
  producto: ProductoPub
  /** En la carta del lote el carrito junta varios locales: de cuál es esta línea. */
  local?: { slug: string; nombre: string }
  cantidad: number
  notas: string
  adicionales: AdicionalPub[]
}

/**
 * Lo que ve el comensal de cada estado. No es el mismo vocabulario del panel:
 * al cliente no le dice nada "pending", le dice algo "el mesero lo está
 * confirmando". Y no aparecen los estados terminales porque un pedido cerrado
 * ya salió de la cuenta de la mesa.
 */
const ESTADO_COMENSAL: Partial<Record<EstadoPedido, { texto: string; clase: string }>> = {
  proposed: { texto: 'Esperando al mesero', clase: 'bg-pendiente-suave text-pendiente' },
  pending: { texto: 'Confirmado', clase: 'bg-pendiente-suave text-pendiente' },
  preparing: { texto: 'En la cocina', clase: 'bg-preparando-suave text-preparando' },
  ready: { texto: 'Listo, ya sale', clase: 'bg-listo-suave text-listo' },
  on_the_way: { texto: 'En camino', clase: 'bg-camino-suave text-camino' },
  delivered: { texto: 'Servido', clase: 'bg-entregado-suave text-entregado' },
}

/**
 * Recuerda un valor en el móvil de quien pide, sin romperse en modo privado.
 *
 * Devuelve el mismo par que `useState`, con actualizador funcional incluido: sin
 * él, dos toques seguidos en la carta —que es exactamente como se añade a un
 * carrito— leen el mismo estado viejo y el segundo plato se pierde.
 */
function useRecordado<T>(clave: string, inicial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [valor, setValor] = useState<T>(() => {
    try {
      const guardado = localStorage.getItem(clave)
      return guardado ? (JSON.parse(guardado) as T) : inicial
    } catch {
      return inicial
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(clave, JSON.stringify(valor))
    } catch {
      // Navegación privada o almacenamiento lleno. Se pierde el carrito al
      // recargar, que es exactamente lo que pasaba antes de recordarlo.
    }
  }, [clave, valor])

  return [valor, setValor]
}

/** El desplazamiento suave se apaga si el sistema lo pide. */
function comportamiento(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

/**
 * Qué sección de la carta se está mirando.
 *
 * La barra de categorías no filtra, solo señala: la carta se recorre entera de
 * arriba abajo como la de papel, y esconder el resto sería quitarle al comensal
 * justo lo que vino a ojear.
 *
 * La regla es la última sección cuyo rótulo ya pasó por debajo de la barra. Se
 * resuelve leyendo posiciones en el propio scroll y no con IntersectionObserver:
 * hacía falta un listener igualmente para el final de la página, y sostener dos
 * mecanismos que pueden discrepar cuesta más que las cuatro lecturas que esto
 * hace. Se leen en cada scroll, sin cachear, porque las fotos de los platos
 * llegan tarde y mueven las secciones bajo los pies.
 */
function useSeccionVisible(claves: string) {
  const [activa, setActiva] = useState<number | null>(null)

  useEffect(() => {
    const ids = claves ? claves.split(',').map(Number) : []
    if (ids.length === 0) return

    const calcular = () => {
      // Abajo del todo ya no queda recorrido para subir la última sección hasta
      // la barra: empieza más abajo de donde el scroll puede llegar. Sin este
      // caso aparte su pestaña no se marca nunca, por mucho que se baje.
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) {
        setActiva(ids[ids.length - 1])
        return
      }

      const limite = ALTO_BARRA + 8
      let elegida = ids[0]

      for (const id of ids) {
        const nodo = document.getElementById(`seccion-${id}`)
        if (nodo && nodo.getBoundingClientRect().top <= limite) elegida = id
      }

      setActiva(elegida)
    }

    calcular()
    window.addEventListener('scroll', calcular, { passive: true })
    window.addEventListener('resize', calcular, { passive: true })

    return () => {
      window.removeEventListener('scroll', calcular)
      window.removeEventListener('resize', calcular)
    }
  }, [claves])

  return [activa, setActiva] as const
}

/**
 * La carta de un local vista desde el QR de una mesa compartida de plazoleta.
 *
 * Es la misma carta con otra mesa: la mesa, su código, su cuenta y sus avisos
 * son del lote (`/lote/{slug}`), y el carrito es uno solo para todos los
 * locales. Al enviar, el backend lo parte en un pedido por local.
 */
export type CartaDelLote = {
  slug: string
  nombre: string
  /** El local que se está viendo. */
  local: string
  mesa: { id: number; number: string } | null
  pideCodigo: boolean
  /** Entra con el carrito abierto: viene de «Ver mi pedido» en la lista de locales. */
  abrirCarrito: boolean
  onVolver: () => void
}

export default function MenuPublico({ lote }: { lote?: CartaDelLote } = {}) {
  const { slug: slugRuta } = useParams()
  const slug = lote?.local ?? slugRuta
  const [params] = useSearchParams()
  const codigoMesa = params.get('mesa') ?? ''
  const cliente = useQueryClient()

  // De quién es la mesa: del local o, en una plazoleta, del lote. El carrito,
  // el nombre y el código van por ese ámbito, así que en el lote se comparten
  // entre todos los locales.
  const ambito = lote ? `lote:${lote.slug}` : slug
  const base = lote ? `/lote/${lote.slug}` : `/menu/${slug}`

  // El carrito sobrevive a recargar y a que se apague la pantalla, que en una
  // mesa pasa constantemente. Va por mesa: el mismo móvil en otra mesa empieza
  // de cero.
  const [carrito, setCarrito] = useRecordado<Linea[]>(`carrito:${ambito}:${codigoMesa}`, [])
  const [nombre, setNombre] = useRecordado<string>(`comensal:${ambito}`, '')
  // Lo último que se pidió desde este móvil en este restaurante, para
  // «Lo de la última vez». Vive en el móvil y no en una cuenta: pedirle a
  // alguien que se registre para repetir un plato es más fricción que ayuda.
  const enLinea = useEnLinea()
  const [ultimo, setUltimo] = useRecordado<UltimoPedido | null>(`ultimo:${slug}`, null)
  const [codigo, setCodigo] = useRecordado<string | null>(`codigo:${ambito}:${codigoMesa}`, null)

  const [configurando, setConfigurando] = useState<ProductoPub | null>(null)
  // 'codigo' es la puerta a la que lleva "Enviar": al pasarla se vuelve al carrito.
  const [hoja, setHoja] = useState<'carrito' | 'comanda' | 'codigo' | null>(
    lote?.abrirCarrito ? 'carrito' : null,
  )
  const [notaGeneral, setNotaGeneral] = useState('')
  const [tipo, setTipo] = useState<TipoPedidoQr>('dine_in')
  const [reciente, setReciente] = useState<number | null>(null)
  // El "añadido" que confirma el toque: sin él, el plato desaparece en una
  // barra que está al otro extremo de la pantalla.
  const [aviso, setAviso] = useState<{ id: number; texto: string } | null>(null)

  useEffect(() => {
    if (!aviso) return

    const t = setTimeout(() => setAviso(null), 1600)
    return () => clearTimeout(t)
  }, [aviso])

  const { data, isLoading, isError } = useQuery({
    queryKey: ['menu-publico', slug, codigoMesa],
    queryFn: async () =>
      (
        await publico.get<MenuPub>(`/menu/${slug}`, {
          // En el lote la mesa no es del local: la resuelve la lista de locales.
          params: codigoMesa && !lote ? { qr: codigoMesa } : {},
        })
      ).data,
    retry: 1,
  })

  const mesaCarta = lote ? lote.mesa : (data?.table ?? null)
  const pideCodigo = Boolean(mesaCarta && (lote ? lote.pideCodigo : data?.table_code_required))
  const sesion = useCodigoMesa({
    base,
    codigoMesa,
    requerido: pideCodigo,
    codigo,
    setCodigo,
  })

  // Bloqueo o freno al consultar la cuenta. Va aparte del error de la consulta,
  // que se borra en cada sondeo mientras no haya datos y haría parpadear el aviso.
  const [problema, setProblema] = useState<string | null>(null)

  // La cuenta de la mesa se refresca sola: mientras miras la carta, alguien
  // sentado enfrente puede estar pidiendo.
  const { data: mesa } = useQuery({
    queryKey: ['estado-mesa', base, codigoMesa, codigo],
    queryFn: async () => {
      try {
        const params = codigo ? { code: codigo } : {}
        const respuesta = await publico.get<EstadoMesaPub>(`${base}/mesa/${codigoMesa}`, {
          params,
        })
        setProblema(null)
        return respuesta.data
      } catch (error) {
        const fallo = falloDeMesa(error)
        if (fallo.tipo === 'codigo') sesion.rechazar(codigo)
        setProblema(
          fallo.tipo === 'bloqueado' || fallo.tipo === 'espera' ? textoDeFallo(fallo, '') : null,
        )
        throw error
      }
    },
    enabled: Boolean(data && mesaCarta) && !sesion.falta,
    refetchInterval: REFRESCO_MESA,
    // Con la pantalla apagada no hay nadie mirando, y el móvil está en una mesa
    // sin cargador.
    refetchIntervalInBackground: false,
    // Reintentar un código rechazado o un bloqueo no lleva a nada.
    retry: (fallos, error) => fallos < 1 && falloDeMesa(error).tipo === 'otro',
  })

  useTitulo(data && `Carta de ${data.restaurant.name}`, true)

  const moneda = data?.restaurant.currency ?? 'COP'
  const rondas = mesa?.orders ?? []

  // Solo las categorías con algo dentro: una pestaña que lleva a una sección
  // vacía es una promesa incumplida.
  const conPlatos = useMemo(
    () => (data?.categories ?? []).filter((c) => c.products.length > 0),
    [data],
  )
  const clavesSecciones = conPlatos.map((c) => c.id).join(',')
  const [seccionActiva, setSeccionActiva] = useSeccionVisible(clavesSecciones)

  const enviar = useMutation({
    mutationFn: async () => {
      const { data: pedido } = await publico.post(lote ? '/orders/lote' : '/orders/qr', {
        ...(lote ? { food_court_slug: lote.slug } : { restaurant_slug: slug }),
        qr_code: codigoMesa,
        code: codigo,
        type: tipo,
        diner_name: nombre.trim() || null,
        notes: notaGeneral || null,
        items: carrito.map((l) => ({
          product_id: l.producto.id,
          quantity: l.cantidad,
          notes: l.notas || null,
          additionals: l.adicionales.map((a) => a.id),
        })),
      })
      // El lote responde un pedido por local; para resaltar basta el primero.
      return (lote ? pedido.orders[0] : pedido) as { id: number; status: EstadoPedido }
    },
    onSuccess: (pedido) => {
      setUltimo({
        items: carrito.map((l) => ({
          product_id: l.producto.id,
          quantity: l.cantidad,
          additional_ids: l.adicionales.map((a) => a.id),
        })),
        at: new Date().toISOString(),
      })
      setCarrito([])
      setNotaGeneral('')
      setTipo('dine_in')
      setReciente(pedido.id)
      // A la cuenta de la mesa, no a una pantalla sin salida: ahí ve su ronda
      // junto a las de los demás y puede seguir pidiendo.
      setHoja('comanda')
      cliente.invalidateQueries({ queryKey: ['estado-mesa', base, codigoMesa] })
    },
    onError: (error) => {
      // Algo del carrito se agotó desde que se cargó la carta: se recarga para
      // que salga marcado y el comensal vea qué quitar.
      if (esAgotado(error)) cliente.invalidateQueries({ queryKey: ['menu-publico'] })
      if (falloDeMesa(error).tipo !== 'codigo') return
      sesion.rechazar(codigo)
      setHoja('codigo')
    },
  })

  const total = useMemo(
    () =>
      carrito.reduce((suma, l) => {
        const extras = l.adicionales.reduce((s, a) => s + Number(a.extra_price), 0)
        return suma + (Number(l.producto.price) + extras) * l.cantidad
      }, 0),
    [carrito],
  )
  const unidades = carrito.reduce((s, l) => s + l.cantidad, 0)

  const productosPorId = useMemo(
    () => new Map((data?.categories ?? []).flatMap((c) => c.products).map((p) => [p.id, p])),
    [data],
  )

  // «¿Algo más?»: los que marcó el dueño y no están ya en el pedido. Cuatro
  // como mucho, que es lo que cabe sin que el carrito parezca una segunda carta.
  const sugeridos = useMemo(
    () =>
      [...productosPorId.values()]
        .filter((p) => p.is_suggested && !carrito.some((l) => l.producto.id === p.id))
        .slice(0, 4),
    [productosPorId, carrito],
  )

  function agregar(
    producto: ProductoPub,
    adicionales: AdicionalPub[],
    notas: string,
    cantidad: number,
  ) {
    const clave = [
      producto.id,
      adicionales.map((a) => a.id).sort().join('-'),
      notas.trim(),
    ].join('|')

    setCarrito((previo) =>
      previo.some((l) => l.clave === clave)
        ? previo.map((l) => (l.clave === clave ? { ...l, cantidad: l.cantidad + cantidad } : l))
        : [
            ...previo,
            {
              clave,
              producto,
              cantidad,
              notas,
              adicionales,
              ...(lote && data ? { local: { slug: lote.local, nombre: data.restaurant.name } } : {}),
            },
          ],
    )

    setConfigurando(null)
    setAviso((a) => ({ id: (a?.id ?? 0) + 1, texto: producto.name }))
  }

  /**
   * «Pedir igual»: lo que pidió otro de la mesa, con sus mismos adicionales.
   * Se busca en la carta de hoy, no se reconstruye del pedido: un plato
   * retirado no se ofrece, y si un adicional ya no está se abre la hoja del
   * producto para elegir en vez de mandar algo distinto sin avisar.
   */
  function pedirIgual(productoId: number, adicionalIds: number[]) {
    const producto = productosPorId.get(productoId)
    if (!producto) return

    const disponibles = producto.additional_groups.flatMap((g) => g.additionals)
    const adicionales = disponibles.filter((a) => adicionalIds.includes(a.id))

    if (adicionales.length !== adicionalIds.length) {
      setHoja(null)
      setConfigurando(producto)
      return
    }

    agregar(producto, adicionales, '', 1)
    setHoja('carrito')
  }

  // Lo que sigue en la carta de lo que se pidió la última vez. Un plato que ya
  // no se vende, o con un adicional agotado, se deja fuera en vez de cambiarlo
  // por otro sin preguntar.
  const repetibles = (ultimo?.items ?? []).flatMap((l) => {
    const producto = productosPorId.get(l.product_id)
    if (!producto) return []
    const disponibles = producto.additional_groups.flatMap((g) => g.additionals)
    const adicionales = disponibles.filter((a) => l.additional_ids.includes(a.id))
    return adicionales.length === l.additional_ids.length ? [{ producto, adicionales, cantidad: l.quantity }] : []
  })

  function repetirUltimo() {
    for (const r of repetibles) agregar(r.producto, r.adicionales, '', r.cantidad)
    setHoja('carrito')
  }

  if (isLoading) return <Cargando />

  if (isError || !data) {
    return (
      <Centrado
        titulo="No encontramos esta carta"
        texto="Puede que el enlace esté mal escrito o que el restaurante no esté abierto ahora mismo. Pídele ayuda a alguien del personal."
      />
    )
  }

  const { restaurant } = data

  // Sin mesa reconocida no se puede pedir: el pedido no sabría a dónde ir. La
  // carta se deja ver igualmente, que para eso también sirve.
  const sinMesa = !mesaCarta

  return (
    <MotionConfig reducedMotion="user">
    <div
      // Aquí es donde la carta deja de ser del producto y pasa a ser del
      // restaurante: estas variables sustituyen la paleta para todo lo que
      // cuelgue debajo, sin tocar una sola clase.
      style={variablesDeCarta(restaurant.brand_color)}
      className="carta-del-local min-h-dvh bg-piedra-50"
    >
      <Portada restaurante={restaurant} mesa={mesaCarta} lote={lote} />

      {pideCodigo && codigo && (
        <div className="mx-auto max-w-2xl px-5 py-3">
          <CodigoCompartir codigo={codigo} />
        </div>
      )}

      {sinMesa && (
        <div className="mx-auto max-w-2xl px-5 pt-5">
          <p className="rounded-xl border border-atencion/40 bg-white p-4 text-sm text-piedra-700">
            <strong className="font-semibold">Estás viendo la carta, pero no puedes pedir.</strong>{' '}
            Escanea el código de tu mesa para hacerlo. Si ya lo hiciste, avisa al personal: puede
            que el adhesivo esté dañado.
          </p>
        </div>
      )}

      {conPlatos.length > 1 && (
        <BarraCategorias
          categorias={conPlatos}
          activa={seccionActiva}
          onElegir={(id) => {
            setSeccionActiva(id)

            const seccion = document.getElementById(`seccion-${id}`)
            if (!seccion) return

            window.scrollTo({
              top: seccion.getBoundingClientRect().top + window.scrollY - ALTO_BARRA,
              behavior: comportamiento(),
            })
          }}
        />
      )}

      <main className="mx-auto max-w-2xl px-5 pb-40 pt-8">
        {!enLinea && (
          <p role="status" className="mb-6 rounded-xl bg-piedra-900 px-4 py-3 text-sm font-semibold text-white">
            Sin conexión. Tu pedido queda guardado en este móvil y lo envías cuando vuelva la señal.
          </p>
        )}

        {mesaCarta && carrito.length === 0 && repetibles.length > 0 && (
          <section
            aria-labelledby="la-ultima-vez"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-piedra-200 bg-white p-4"
          >
            <div className="min-w-0 flex-1">
              <h2 id="la-ultima-vez" className="font-semibold text-piedra-900">
                Lo de la última vez
              </h2>
              <p className="truncate text-sm text-piedra-600">
                {repetibles.map((r) => `${r.cantidad}× ${r.producto.name}`).join(', ')}
              </p>
            </div>
            <button
              type="button"
              onClick={repetirUltimo}
              className="min-h-11 shrink-0 rounded-xl border border-marca-600 px-4 text-sm font-semibold text-marca-800"
            >
              Pedir lo mismo
            </button>
          </section>
        )}

        {data?.express && (
          <p className="mb-6 rounded-xl bg-piedra-100 px-4 py-3 text-sm text-piedra-700">
            Hay mucha gente en este momento: por ahora mostramos los platos que salen más rápido.
          </p>
        )}
        {conPlatos.map((categoria) => {
          return (
            <section
              key={categoria.id}
              id={`seccion-${categoria.id}`}
              data-categoria={categoria.id}
              className="mb-11"
            >
              <RotuloSeccion nombre={categoria.name} platos={categoria.products.length} />

              <ul>
                {categoria.products.map((producto) => (
                  <li key={producto.id}>
                    <Plato
                      producto={producto}
                      moneda={moneda}
                      deshabilitado={sinMesa}
                      onVer={() => setConfigurando(producto)}
                      onElegir={() =>
                        producto.additional_groups.some((g) => g.additionals.length > 0)
                          ? setConfigurando(producto)
                          : agregar(producto, [], '', 1)
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          )
        })}

        {data.categories.every((c) => c.products.length === 0) && (
          <p className="rounded-2xl border border-dashed border-piedra-300 p-12 text-center text-piedra-500">
            Esta carta todavía no tiene platos.
          </p>
        )}

        {/* La única firma del producto: pequeña y en gris, para que la carta
            siga siendo del restaurante. */}
        <p className="pt-4 text-center text-xs text-piedra-500">Con tecnología de Talva</p>
      </main>

      <AnimatePresence>
        {aviso && !hoja && (
          <motion.p
            key={aviso.id}
            role="status"
            initial={{ opacity: 0, y: 30, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10 }}
            className="pointer-events-none fixed inset-x-0 bottom-32 z-40 mx-auto w-fit max-w-[85%] truncate rounded-full bg-piedra-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xl"
          >
            ✓ {aviso.texto} añadido
          </motion.p>
        )}
      </AnimatePresence>

      {!hoja && (
        <BarraMesa
          unidades={unidades}
          totalCarrito={total}
          rondas={rondas.length}
          totalMesa={mesa?.total ?? 0}
          moneda={moneda}
          hayMesa={Boolean(mesa) || sesion.falta || problema !== null}
          sinCuenta={sesion.falta || !mesa}
          rotulo={
            sesion.cerrada
              ? 'La cuenta de esta mesa se cerró'
              : (!sesion.falta && problema) || 'Llamar al mesero o pedir la cuenta'
          }
          onCarrito={() => setHoja('carrito')}
          onComanda={() => setHoja('comanda')}
        />
      )}

      {configurando && (
        <HojaProducto
          producto={configurando}
          moneda={moneda}
          onCancelar={() => setConfigurando(null)}
          onAgregar={(ad, notas, cantidad) => agregar(configurando, ad, notas, cantidad)}
        />
      )}

      {(hoja === 'carrito' || (hoja === 'codigo' && !sesion.falta)) && (
        <HojaCarrito
          carrito={carrito}
          porLocal={Boolean(lote)}
          moneda={moneda}
          total={total}
          nota={notaGeneral}
          onNota={setNotaGeneral}
          nombre={nombre}
          onNombre={setNombre}
          tipo={tipo}
          onTipo={setTipo}
          mesa={mesaCarta?.number ?? ''}
          enviando={enviar.isPending}
          error={
            // Un código rechazado no es un error del carrito: lo cuenta la puerta.
            enviar.isError && falloDeMesa(enviar.error).tipo !== 'codigo'
              ? textoDeFallo(
                  falloDeMesa(enviar.error),
                  'No pudimos enviar el pedido. Inténtalo otra vez.',
                )
              : null
          }
          sugeridos={sugeridos}
          onSugerido={(p) =>
            // Con adicionales obligatorios no se puede añadir a ciegas.
            p.additional_groups.some((g) => g.is_required && g.additionals.length > 0)
              ? (setHoja(null), setConfigurando(p))
              : agregar(p, [], '', 1)
          }
          onCerrar={() => setHoja(null)}
          onCambiarCantidad={(clave, cantidad) =>
            setCarrito((previo) =>
              cantidad <= 0
                ? previo.filter((l) => l.clave !== clave)
                : previo.map((l) => (l.clave === clave ? { ...l, cantidad } : l)),
            )
          }
          onEnviar={() => (sesion.falta ? setHoja('codigo') : enviar.mutate())}
        />
      )}

      {sesion.falta && (hoja === 'comanda' || hoja === 'codigo') && (
        <Hoja
          titulo={mesaCarta ? `Mesa ${mesaCarta.number}` : 'La cuenta'}
          onCerrar={() => setHoja(null)}
          cerrar="Seguir viendo"
        >
          <CodigoMesa
            base={base}
            codigoMesa={codigoMesa}
            cerrada={sesion.cerrada}
            falloAlAbrir={sesion.apertura.error}
            onEntrar={(bueno, estado) => {
              cliente.setQueryData(['estado-mesa', base, codigoMesa, bueno], estado)
              setCodigo(bueno)
              setHoja(hoja === 'codigo' ? 'carrito' : 'comanda')
            }}
            onReabrir={sesion.reabrir}
          />
        </Hoja>
      )}

      {hoja === 'comanda' && !sesion.falta && (
        <HojaComanda
          rondas={rondas}
          puedePedir={(id) => id !== null && productosPorId.has(id) && !sinMesa}
          onPedirIgual={pedirIgual}
          comensales={mesa?.diners ?? []}
          yo={nombre}
          total={mesa?.total ?? 0}
          moneda={moneda}
          mesa={mesaCarta?.number ?? ''}
          reciente={reciente}
          problema={problema}
          avisos={
            mesa && (
              <>
                <BotonesAviso
                  base={base}
                  codigoMesa={codigoMesa}
                  codigo={codigo}
                  aviso={mesa.call_type}
                  onCodigoRechazado={sesion.rechazar}
                />
                {pideCodigo && codigo && (
                  <div className="mb-3">
                    <CodigoCompartir codigo={codigo} />
                  </div>
                )}
              </>
            )
          }
          onCerrar={() => {
            setHoja(null)
            setReciente(null)
          }}
        />
      )}
    </div>
    </MotionConfig>
  )
}

/**
 * La cabecera.
 *
 * El color va plano y a plena saturación, y la foto de la fachada va debajo
 * como una banda propia en vez de detrás del texto. Un degradado oscuro sobre
 * la foto es lo que hace todo el mundo, y neutraliza justo lo que aquí importa:
 * con él, la cabecera de todos los restaurantes acaba siendo del mismo gris.
 */
function Portada({
  restaurante,
  mesa,
  lote,
}: {
  restaurante: MenuPub['restaurant']
  mesa: MenuPub['table']
  lote?: CartaDelLote
}) {
  return (
    <header>
      <div
        className={`px-5 pb-7 ${lote ? 'pt-3' : 'pt-9'}`}
        style={{
          background: 'var(--marca-pura, var(--color-marca-700))',
          color: 'var(--tinta-marca, #ffffff)',
        }}
      >
        {lote && (
          <div className="mx-auto mb-4 max-w-2xl">
            <button
              type="button"
              onClick={lote.onVolver}
              className="-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold underline-offset-4 hover:underline"
            >
              <span aria-hidden="true">←</span> Todos los locales de {lote.nombre}
            </button>
          </div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="mx-auto flex max-w-2xl items-end gap-4"
        >
          {restaurante.logo_url && (
            <img
              src={restaurante.logo_url}
              alt=""
              className="h-16 w-16 shrink-0 rounded-2xl bg-white/95 object-contain p-1.5"
            />
          )}

          <div className="min-w-0 flex-1">
            {/* El interletraje va en línea y no como utilidad: la regla base
                `h1,h2,h3` de index.css vive fuera de las capas de Tailwind y
                gana a `tracking-*`, que sí está dentro de una. */}
            <h1
              className="text-[2rem] font-extrabold leading-[1.05]"
              style={{ letterSpacing: '-0.03em' }}
            >
              {restaurante.name}
            </h1>
            {/* Sin opacidad. La jerarquía sale del tamaño y el peso, porque el
                color de marca lo elige cada restaurante: bajar la opacidad del
                texto sobre un fondo cualquiera es apostar a que el contraste
                aguante, y con un tono claro no aguanta. */}
            {restaurante.address && (
              <p className="mt-1.5 truncate text-sm font-medium">{restaurante.address}</p>
            )}
          </div>
        </motion.div>

        {/* Troquelado en vez de relleno: un fondo translúcido tiñe la tinta
            con el color de la cabecera y le come contraste justo al dato que
            confirma que estás pidiendo a tu mesa y no a la de al lado. */}
        {mesa && (
          <div className="mx-auto mt-6 max-w-2xl">
            <p
              className="inline-flex items-baseline gap-2.5 rounded-full border px-4 py-1.5"
              style={{ borderColor: 'color-mix(in srgb, var(--tinta-marca, #fff) 45%, transparent)' }}
            >
              <span
                className="text-micro font-semibold uppercase"
                style={{ letterSpacing: '0.16em' }}
              >
                Mesa
              </span>
              <span className="cifras text-lg font-bold">{mesa.number}</span>
            </p>
          </div>
        )}
      </div>

      {restaurante.cover_url && (
        <div className="overflow-hidden">
          <motion.img
            src={restaurante.cover_url}
            alt=""
            initial={{ scale: 1.25 }}
            animate={{ scale: 1 }}
            transition={{ duration: 1.4, ease: 'easeOut' }}
            className="h-40 w-full object-cover sm:h-56"
          />
        </div>
      )}
    </header>
  )
}

/**
 * Las categorías, siempre a mano.
 *
 * Señala dónde estás; no filtra. La carta se recorre entera como la de papel, y
 * esconder el resto sería quitarle al comensal justo lo que vino a ojear.
 *
 * Sin emoji por categoría, aunque quede más vistoso: no hay campo que los
 * guarde, y adivinarlos por el nombre acierta con "Sopas" y falla con
 * "Fritanga" o "Menú del día". Lo mismo que con las fotos de producto, aquí lo
 * que hay que aguantar es lo que escriba cada restaurante.
 */
function BarraCategorias({
  categorias,
  activa,
  onElegir,
}: {
  categorias: MenuPub['categories']
  activa: number | null
  onElegir: (id: number) => void
}) {
  const tira = useRef<HTMLDivElement>(null)

  // Hasta que el observador dispare no hay sección activa, y en el primer
  // render la carta ni siquiera ha llegado. Se deriva aquí en vez de sembrar el
  // estado: al abrir, lo que se está mirando es la primera sección.
  const actual = activa ?? categorias[0]?.id ?? null

  // La pestaña activa se trae al centro sola. Se mueve solo la tira, nunca la
  // página: `scrollIntoView` habría arrastrado también el scroll vertical y
  // peleado con el salto que acaba de hacer el usuario.
  useEffect(() => {
    const carril = tira.current
    const boton = carril?.querySelector<HTMLElement>('[data-activa="true"]')
    if (!carril || !boton) return

    carril.scrollTo({
      left: Math.max(0, boton.offsetLeft - carril.clientWidth / 2 + boton.clientWidth / 2),
      behavior: comportamiento(),
    })
  }, [actual])

  return (
    <nav
      aria-label="Secciones de la carta"
      className="sticky top-0 z-20 border-b border-piedra-200 bg-white/95 backdrop-blur"
    >
      <div
        ref={tira}
        className="mx-auto flex max-w-2xl gap-1 overflow-x-auto px-3
                   [-ms-overflow-style:none] [scrollbar-width:none]
                   [&::-webkit-scrollbar]:hidden"
      >
        {categorias.map((categoria) => {
          const puesta = categoria.id === actual

          return (
            <button
              key={categoria.id}
              data-activa={puesta}
              aria-current={puesta ? 'true' : undefined}
              onClick={() => onElegir(categoria.id)}
              className={`min-h-12 shrink-0 whitespace-nowrap border-b-2 px-3 text-sm font-semibold ${
                puesta ? 'border-marca-700 text-marca-800' : 'border-transparent text-piedra-500'
              }`}
            >
              {categoria.name}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

/**
 * El rótulo de sección de una carta impresa: nombre, filete hasta el margen y
 * el número de platos donde en el papel irían los puntos suspensivos hasta el
 * precio. El número no es decoración — dice cuánto hay que recorrer antes de
 * decidir.
 */
function RotuloSeccion({ nombre, platos }: { nombre: string; platos: number }) {
  return (
    <div className="mb-5 flex items-center gap-4">
      <h2
        className="text-micro font-bold uppercase text-marca-800"
        style={{ letterSpacing: '0.18em' }}
      >
        {nombre}
      </h2>
      <span className="h-px flex-1 bg-piedra-300" />
      <span className="cifras text-micro text-piedra-500">{platos}</span>
    </div>
  )
}

function Plato({
  producto,
  moneda,
  deshabilitado,
  onVer,
  onElegir,
}: {
  producto: ProductoPub
  moneda: string
  deshabilitado: boolean
  onVer: () => void
  onElegir: () => void
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-30px' }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
      className="flex items-center gap-3 border-b border-piedra-200 py-4 last:border-b-0"
    >
      {/* Tocar el plato lo muestra en grande; el "+" lo pide sin más pasos. */}
      <button
        onClick={onVer}
        disabled={deshabilitado}
        className="flex min-w-0 flex-1 items-center gap-4 text-left disabled:opacity-60"
      >
        <motion.span whileTap={{ scale: 0.93 }} className="shrink-0">
          <FotoProducto
            nombre={producto.name}
            url={producto.image_url}
            redondeo="rounded-2xl"
            className="h-24 w-24 text-2xl shadow-sm"
          />
        </motion.span>

        {/* Nombre, descripción y precio en una sola columna: el ojo baja una vez
            por plato en lugar de cruzar la fila para emparejar precio y nombre. */}
        <span className="block min-w-0 flex-1">
          <span className="block font-semibold leading-snug text-piedra-900">{producto.name}</span>
          {producto.description && (
            <span className="mt-1 line-clamp-2 text-sm leading-snug text-piedra-500">
              {producto.description}
            </span>
          )}
          <span className="cifras mt-1.5 block font-bold text-piedra-900">
            {dinero(producto.price, moneda)}
          </span>
        </span>
      </button>

      {!deshabilitado && (
        <motion.button
          onClick={onElegir}
          whileTap={{ scale: 0.75, rotate: 90 }}
          aria-label={`Añadir ${producto.name}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl font-bold shadow-md"
          style={{
            background: 'var(--marca-pura, var(--color-marca-700))',
            color: 'var(--tinta-marca, #ffffff)',
          }}
        >
          +
        </motion.button>
      )}
    </motion.div>
  )
}

/**
 * La barra de abajo, que es lo único que esta carta tiene y una impresa no
 * puede tener.
 *
 * Hace dos trabajos en un solo sitio: lo que llevas puesto tú y lo que lleva la
 * mesa entera. Separarlos en dos barras dejaría la mitad de un móvil ocupada
 * por controles, así que la cuenta de la mesa pasa a ser una línea fina encima
 * cuando además hay carrito.
 */
function BarraMesa({
  unidades,
  totalCarrito,
  rondas,
  totalMesa,
  moneda,
  hayMesa,
  sinCuenta,
  rotulo,
  onCarrito,
  onComanda,
}: {
  unidades: number
  totalCarrito: number
  rondas: number
  totalMesa: number
  moneda: string
  /** La mesa responde: hay desde dónde llamar aunque no se haya pedido nada. */
  hayMesa: boolean
  /** Este móvil aún no está dentro: no hay total que enseñar. */
  sinCuenta: boolean
  /** Lo que se ofrece cuando no hay pedidos que contar. */
  rotulo: string
  onCarrito: () => void
  onComanda: () => void
}) {
  const previo = useRef(rondas)
  const [avisa, setAvisa] = useState(false)

  useEffect(() => {
    // Creció sin que fuera cosa tuya: alguien más de la mesa acaba de pedir.
    if (rondas > previo.current) {
      setAvisa(true)
      const t = setTimeout(() => setAvisa(false), 2200)
      return () => clearTimeout(t)
    }
    previo.current = rondas
  }, [rondas])

  if (unidades === 0 && rondas === 0 && !hayMesa) return null

  if (unidades === 0) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-piedra-200 bg-white/95 p-3 backdrop-blur">
        <button
          onClick={onComanda}
          className={`mx-auto flex w-full max-w-2xl items-center justify-between gap-3 rounded-xl
                      border border-piedra-300 px-4 py-3 text-left transition-colors
                      ${avisa ? 'border-marca-500 bg-marca-50' : ''}`}
        >
          <span>
            <span className="block text-micro font-semibold uppercase tracking-[0.14em] text-piedra-500">
              {avisa ? 'Alguien más acaba de pedir' : 'Cuenta de la mesa'}
            </span>
            <span className="text-sm font-medium text-piedra-800">
              {rondas === 0
                ? rotulo
                : rondas === 1
                  ? '1 pedido'
                  : `${rondas} pedidos`}
            </span>
          </span>
          {!sinCuenta && (
            <span className="cifras text-lg font-bold text-piedra-900">
              {dinero(totalMesa, moneda)}
            </span>
          )}
        </button>
      </div>
    )
  }

  return (
    <div className="fixed inset-x-0 bottom-0 z-30">
      {(rondas > 0 || hayMesa) && (
        <button
          onClick={onComanda}
          className="flex w-full items-center justify-center gap-2 border-t border-piedra-200
                     bg-white/95 px-5 py-2 min-h-11 text-xs text-piedra-600 backdrop-blur"
        >
          {rondas > 0 ? (
            <>
              La mesa lleva{' '}
              <span className="cifras font-bold text-piedra-800">{dinero(totalMesa, moneda)}</span>
              <span className="text-piedra-600">· ver</span>
            </>
          ) : (
            rotulo
          )}
        </button>
      )}

      <motion.button
        initial={{ y: 80 }}
        animate={{ y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        whileTap={{ scale: 0.98 }}
        onClick={onCarrito}
        className="flex w-full items-center justify-between gap-3 px-5 py-4"
        style={{
          background: 'var(--marca-pura, var(--color-marca-700))',
          color: 'var(--tinta-marca, #ffffff)',
        }}
      >
        <motion.span
          key={unidades}
          initial={{ scale: 1.6 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 18 }}
          className="cifras flex h-8 w-8 items-center justify-center rounded-full border font-bold"
          style={{ borderColor: 'color-mix(in srgb, var(--tinta-marca, #fff) 45%, transparent)' }}
        >
          {unidades}
        </motion.span>
        <span className="font-semibold">Ver mi pedido</span>
        <span className="cifras font-bold">{dinero(totalCarrito, moneda)}</span>
      </motion.button>
    </div>
  )
}

/** La cuenta de la mesa, ronda por ronda. */
/**
 * Lo que le toca a cada uno.
 *
 * El dato sale solo: desde el QR cada comensal abre su propio pedido, así que
 * "lo de Ana" ya viene separado del servidor. Aquí solo hay que decidir qué
 * mirar primero, y eso es **lo tuyo**: quien abre esto lo hace en su móvil, con
 * su nombre guardado, y lo que quiere saber es cuánto pone él. El resto de la
 * mesa es contexto.
 *
 * El reparto a partes iguales va aparte y no sustituye al otro: son dos formas
 * distintas de repartir y en una mesa se discuten las dos.
 */
function Reparto({
  comensales,
  yo,
  total,
  moneda,
  modo,
  onModo,
}: {
  comensales: ComensalPub[]
  yo: string
  total: number
  moneda: string
  modo: 'suyo' | 'iguales'
  onModo: (v: 'suyo' | 'iguales') => void
}) {
  const normal = (v: string | null) => (v ?? '').trim().toLowerCase()
  const mio = yo.trim() ? comensales.find((c) => normal(c.diner_name) === normal(yo)) : undefined

  // A partes iguales se divide entre los grupos que hay. Los pedidos sin
  // nombre cuentan como uno: no se sabe cuántas personas son, y suponerlo
  // cambiaría la cifra que alguien va a pagar.
  const partes = comensales.length
  const igual = partes > 0 ? total / partes : 0

  return (
    <section className="mb-5">
      <div className="mb-3 grid grid-cols-2 gap-2">
        {(
          [
            ['suyo', 'Cada quien lo suyo'],
            ['iguales', 'A partes iguales'],
          ] as ['suyo' | 'iguales', string][]
        ).map(([valor, etiqueta]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={modo === valor}
            onClick={() => onModo(valor)}
            className={`min-h-12 rounded-xl border px-3 text-sm font-semibold ${
              modo === valor
                ? 'border-marca-600 bg-marca-50 text-marca-800'
                : 'border-piedra-300 text-piedra-600'
            }`}
          >
            {etiqueta}
          </button>
        ))}
      </div>

      {modo === 'iguales' ? (
        <div className="rounded-xl border border-piedra-200 bg-white p-4 text-center">
          <p className="text-micro font-semibold uppercase text-piedra-500" style={{ letterSpacing: '0.14em' }}>
            Cada uno, entre {partes}
          </p>
          <p className="cifras mt-1 text-3xl font-bold text-piedra-900">{dinero(igual, moneda)}</p>
        </div>
      ) : (
        <>
          {/* Lo tuyo primero y en grande: es la cifra que has venido a ver. */}
          {mio && (
            <div className="mb-2 rounded-xl border-2 border-marca-600 bg-marca-50 p-4">
              <p className="text-micro font-semibold uppercase text-marca-800" style={{ letterSpacing: '0.14em' }}>
                Lo tuyo
              </p>
              <p className="cifras mt-0.5 text-3xl font-bold text-marca-900">
                {dinero(mio.total, moneda)}
              </p>
            </div>
          )}

          <ul className="overflow-hidden rounded-xl border border-piedra-200 bg-white">
            {comensales.map((c, i) => (
              <li
                key={c.diner_name ?? `sin-nombre-${i}`}
                className="flex items-baseline justify-between gap-3 border-b border-piedra-100 px-4 py-3 last:border-b-0"
              >
                <span className="min-w-0 truncate text-piedra-800">
                  {c.diner_name ?? 'Sin nombre'}
                  {c.diner_name && mio?.diner_name === c.diner_name && (
                    <span className="ml-2 text-xs font-semibold text-marca-700">tú</span>
                  )}
                </span>
                <span className="cifras shrink-0 font-bold text-piedra-900">
                  {dinero(c.total, moneda)}
                </span>
              </li>
            ))}
          </ul>

          {!mio && yo.trim() === '' && (
            <p className="mt-2 text-xs text-piedra-500">
              Pon tu nombre al pedir y aquí verás lo tuyo aparte.
            </p>
          )}
        </>
      )}
    </section>
  )
}

function HojaComanda({
  rondas,
  puedePedir,
  onPedirIgual,
  comensales,
  yo,
  total,
  moneda,
  mesa,
  reciente,
  problema,
  avisos,
  onCerrar,
}: {
  rondas: RondaMesa[]
  /** Si el plato se sigue vendiendo hoy: solo entonces se ofrece «Pedir igual». */
  puedePedir: (productoId: number | null) => boolean
  onPedirIgual: (productoId: number, adicionalIds: number[]) => void
  comensales: ComensalPub[]
  yo: string
  total: number
  moneda: string
  mesa: string
  reciente: number | null
  /** Por qué no se puede consultar la cuenta ahora mismo. */
  problema: string | null
  avisos: React.ReactNode
  onCerrar: () => void
}) {
  const [reparto, setReparto] = useState<'suyo' | 'iguales'>('suyo')
  // Sin cuenta que enseñar, ni "no hay pedidos" ni un total en cero: no se sabe.
  const aCiegas = problema !== null && rondas.length === 0

  return (
    <Hoja titulo={mesa ? `Mesa ${mesa}` : 'La cuenta'} onCerrar={onCerrar} cerrar="Seguir viendo">
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {problema && (
          <p
            role="alert"
            className="mb-4 rounded-lg bg-cancelado-suave px-3 py-2 text-sm text-cancelado"
          >
            {problema}
          </p>
        )}

        {comensales.length > 1 && (
          <Reparto
            comensales={comensales}
            yo={yo}
            total={total}
            moneda={moneda}
            modo={reparto}
            onModo={setReparto}
          />
        )}

        {aCiegas ? null : rondas.length === 0 ? (
          <p className="py-10 text-center text-piedra-500">
            Todavía no han pedido nada. Lo que pida cualquiera de la mesa aparece aquí.
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {rondas.map((ronda) => {
              const estado = ESTADO_COMENSAL[ronda.status]
              const esTuyo = ronda.id === reciente

              return (
                <li
                  key={ronda.id}
                  className={`rounded-xl border p-4 ${
                    esTuyo ? 'border-marca-500 bg-marca-50' : 'border-piedra-200 bg-white'
                  }`}
                >
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className="text-micro font-bold uppercase tracking-[0.14em] text-piedra-500">
                      Pedido {ronda.round}
                    </span>
                    {ronda.restaurant && (
                      <span className="text-sm font-semibold text-marca-800">
                        {ronda.restaurant.name}
                      </span>
                    )}
                    {ronda.diner_name && (
                      <span className="text-sm font-semibold text-piedra-800">
                        {ronda.diner_name}
                      </span>
                    )}
                    {ronda.type === 'takeaway' && (
                      <span className="rounded-full bg-piedra-200 px-2 py-0.5 text-micro font-semibold text-piedra-700">
                        Para llevar
                      </span>
                    )}
                    {estado && (
                      <span
                        className={`ml-auto rounded-full px-2.5 py-0.5 text-micro font-semibold ${estado.clase}`}
                      >
                        {estado.texto}
                      </span>
                    )}
                  </div>

                  <ul className="flex flex-col gap-1.5">
                    {ronda.items.map((item, i) => (
                      <li key={i} className="flex items-baseline gap-3 text-sm">
                        <span className="cifras shrink-0 text-piedra-500">
                          {item.is_share ? `1/${item.shared_parts}` : `${item.quantity}×`}
                        </span>
                        <span className="min-w-0 flex-1 text-piedra-800">
                          {item.name}
                          {item.additionals.length > 0 && (
                            <span className="text-piedra-500"> · {item.additionals.join(', ')}</span>
                          )}
                          {item.shared_parts && !item.is_share && (
                            <span className="text-piedra-600"> · dividido entre {item.shared_parts}</span>
                          )}
                        </span>
                        <span className="cifras shrink-0 text-piedra-600">
                          {dinero(item.subtotal, moneda)}
                        </span>
                        {!item.is_share && puedePedir(item.product_id) && (
                          <button
                            onClick={() => onPedirIgual(item.product_id as number, item.additional_ids)}
                            aria-label={`Pedir igual: ${item.name}`}
                            className="-my-3 -mr-2 flex min-h-11 shrink-0 items-center rounded-full px-2 text-sm font-semibold text-marca-800 underline underline-offset-4"
                          >
                            Igual
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <footer className="border-t border-piedra-200 p-5">
        {!aCiegas && (
          <div className="mb-3 flex items-baseline justify-between">
            <span className="font-semibold text-piedra-700">Total de la mesa</span>
            <span className="cifras text-2xl font-bold text-piedra-900">
              {dinero(total, moneda)}
            </span>
          </div>
        )}

        {avisos}

        <button
          onClick={onCerrar}
          className="min-h-13 w-full rounded-xl font-semibold"
          style={{
            background: 'var(--marca-pura, var(--color-marca-700))',
            color: 'var(--tinta-marca, #ffffff)',
          }}
        >
          Pedir algo más
        </button>

        <p className="mt-3 text-center text-xs text-piedra-500">
          {/* En una plazoleta cada ronda trae su local, y cada local cobra lo suyo. */}
          {rondas.some((r) => r.restaurant)
            ? 'Se paga al final con el personal: cada local cobra lo suyo.'
            : 'Se paga al final, todo junto, con el personal.'}
        </p>
      </footer>
    </Hoja>
  )
}

function HojaProducto({
  producto,
  moneda,
  onCancelar,
  onAgregar,
}: {
  producto: ProductoPub
  moneda: string
  onCancelar: () => void
  onAgregar: (adicionales: AdicionalPub[], notas: string, cantidad: number) => void
}) {
  const [elegidos, setElegidos] = useState<Record<number, number[]>>({})
  const [notas, setNotas] = useState('')
  const [cantidad, setCantidad] = useState(1)

  const grupos = producto.additional_groups.filter((g) => g.additionals.length > 0)

  const seleccionados = grupos.flatMap((g) =>
    g.additionals.filter((a) => (elegidos[g.id] ?? []).includes(a.id)),
  )
  const faltan = grupos.filter((g) => g.is_required && (elegidos[g.id] ?? []).length === 0)

  const extras = seleccionados.reduce((s, a) => s + Number(a.extra_price), 0)
  const total = (Number(producto.price) + extras) * cantidad

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm sm:items-center"
    >
      <motion.div
        initial={{ y: '40%' }}
        animate={{ y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 32 }}
        className="flotante flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white sm:rounded-3xl"
      >
        {producto.image_url && (
          <div className="shrink-0 overflow-hidden">
            <motion.img
              src={producto.image_url}
              alt={producto.name}
              initial={{ scale: 1.2 }}
              animate={{ scale: 1 }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
              className="h-56 w-full object-cover max-[700px]:h-44"
            />
          </div>
        )}
        <header className="border-b border-piedra-200 px-5 py-4">
          <h2 className="text-lg font-bold text-piedra-900">{producto.name}</h2>
          {producto.description && (
            <p className="mt-0.5 text-sm text-piedra-500">{producto.description}</p>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {grupos.map((grupo) => {
            const unico = grupo.selection_type === 'single'

            return (
              <fieldset key={grupo.id} className="mb-5">
                <legend className="mb-2 flex items-center gap-2 font-semibold text-piedra-800">
                  {grupo.name}
                  {grupo.is_required && (
                    <span className="rounded-full bg-pendiente-suave px-2 py-0.5 text-[11px] font-semibold text-pendiente">
                      Elige una
                    </span>
                  )}
                </legend>

                <div className="flex flex-col gap-1.5">
                  {grupo.additionals.map((a) => {
                    const marcado = (elegidos[grupo.id] ?? []).includes(a.id)

                    return (
                      <label
                        key={a.id}
                        className={`flex min-h-13 cursor-pointer items-center gap-3 rounded-xl border px-4 ${
                          marcado ? 'border-marca-500 bg-marca-50' : 'border-piedra-200'
                        }`}
                      >
                        <input
                          type={unico ? 'radio' : 'checkbox'}
                          name={`g-${grupo.id}`}
                          checked={marcado}
                          onChange={() =>
                            setElegidos((p) => {
                              const act = p[grupo.id] ?? []
                              if (unico) {
                                return { ...p, [grupo.id]: act.includes(a.id) ? [] : [a.id] }
                              }
                              return {
                                ...p,
                                [grupo.id]: act.includes(a.id)
                                  ? act.filter((x) => x !== a.id)
                                  : [...act, a.id],
                              }
                            })
                          }
                          className="h-5 w-5 accent-marca-600"
                        />
                        <span className="flex-1 text-piedra-800">{a.name}</span>
                        {Number(a.extra_price) > 0 && (
                          <span className="cifras text-sm text-piedra-500">
                            +{dinero(a.extra_price, moneda)}
                          </span>
                        )}
                      </label>
                    )
                  })}
                </div>
              </fieldset>
            )
          })}

          <label className="flex flex-col gap-1.5">
            <span className="font-semibold text-piedra-800">
              ¿Algo especial? <span className="font-normal text-piedra-500">(opcional)</span>
            </span>
            <textarea
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              rows={2}
              placeholder="Sin cebolla, poco picante…"
              className="rounded-xl border border-piedra-300 px-3.5 py-2.5 focus:border-marca-500 focus:outline-none"
            />
          </label>
        </div>

        <footer className="border-t border-piedra-200 p-4">
          <div className="mb-3 flex items-center justify-between">
            <ContadorPub valor={cantidad} onCambio={setCantidad} />
            <span className="cifras text-xl font-bold text-piedra-900">{dinero(total, moneda)}</span>
          </div>

          <div className="flex gap-2">
            <button
              onClick={onCancelar}
              className="min-h-13 flex-1 rounded-xl border border-piedra-300 font-semibold text-piedra-700"
            >
              Cancelar
            </button>
            <button
              onClick={() => onAgregar(seleccionados, notas, cantidad)}
              disabled={faltan.length > 0}
              className="min-h-13 flex-[2] rounded-xl font-semibold disabled:opacity-40"
              style={{
                background: 'var(--marca-pura, var(--color-marca-700))',
                color: 'var(--tinta-marca, #ffffff)',
              }}
            >
              {faltan.length > 0 ? `Elige ${faltan[0].name}` : 'Añadir'}
            </button>
          </div>
        </footer>
      </motion.div>
    </motion.div>
  )
}

function HojaCarrito({
  carrito,
  porLocal,
  moneda,
  total,
  nota,
  onNota,
  nombre,
  onNombre,
  tipo,
  onTipo,
  mesa,
  enviando,
  error,
  sugeridos,
  onSugerido,
  onCerrar,
  onCambiarCantidad,
  onEnviar,
}: {
  sugeridos: ProductoPub[]
  onSugerido: (p: ProductoPub) => void
  carrito: Linea[]
  /** Carta del lote: cada línea dice de qué local es. */
  porLocal: boolean
  moneda: string
  total: number
  nota: string
  onNota: (v: string) => void
  nombre: string
  onNombre: (v: string) => void
  tipo: TipoPedidoQr
  onTipo: (v: TipoPedidoQr) => void
  mesa: string
  enviando: boolean
  error: string | null
  onCerrar: () => void
  onCambiarCantidad: (clave: string, cantidad: number) => void
  onEnviar: () => void
}) {
  return (
    <Hoja titulo="Mi pedido" onCerrar={onCerrar} cerrar="Seguir viendo">
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <ul className="flex flex-col gap-3">
          {carrito.map((l) => {
            const extras = l.adicionales.reduce((s, a) => s + Number(a.extra_price), 0)

            return (
              <li key={l.clave} className="flex items-start gap-3 border-b border-piedra-100 pb-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-piedra-900">{l.producto.name}</p>
                  {porLocal && l.local && (
                    <p className="text-sm font-medium text-marca-800">{l.local.nombre}</p>
                  )}
                  {l.adicionales.length > 0 && (
                    <p className="text-sm text-piedra-500">
                      {l.adicionales.map((a) => a.name).join(', ')}
                    </p>
                  )}
                  {l.notas && <p className="text-sm italic text-pendiente">{l.notas}</p>}
                  <p className="cifras mt-1 text-sm text-piedra-600">
                    {dinero((Number(l.producto.price) + extras) * l.cantidad, moneda)}
                  </p>
                </div>

                <ContadorPub
                  valor={l.cantidad}
                  minimo={0}
                  onCambio={(v) => onCambiarCantidad(l.clave, v)}
                />
              </li>
            )
          })}
        </ul>

        {sugeridos.length > 0 && carrito.length > 0 && (
          <section className="mt-5" aria-labelledby="algo-mas">
            <h3 id="algo-mas" className="mb-2 font-semibold text-piedra-800">
              ¿Algo más?
            </h3>
            <ul className="flex flex-col gap-2">
              {sugeridos.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onSugerido(p)}
                    className="flex min-h-13 w-full items-center gap-3 rounded-xl border border-piedra-200 px-3 text-left hover:border-marca-400"
                  >
                    <span className="min-w-0 flex-1 truncate text-piedra-800">{p.name}</span>
                    <span className="cifras shrink-0 text-sm text-piedra-600">{dinero(p.price, moneda)}</span>
                    <span
                      aria-hidden
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-lg font-bold"
                      style={{
                        background: 'var(--marca-pura, var(--color-marca-700))',
                        color: 'var(--tinta-marca, #ffffff)',
                      }}
                    >
                      +
                    </span>
                    <span className="sr-only">Añadir</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Dónde se come. Va aquí y no por plato: cocina y empaquetado se
            deciden por comanda, y partir una comanda en dos destinos es lo que
            hace que llegue medio pedido frío. */}
        <fieldset className="mt-6">
          <legend className="mb-2 font-semibold text-piedra-800">¿Cómo lo servimos?</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['dine_in', mesa ? `Aquí, mesa ${mesa}` : 'Aquí'],
                ['takeaway', 'Para llevar'],
              ] as [TipoPedidoQr, string][]
            ).map(([valor, etiqueta]) => (
              <button
                key={valor}
                type="button"
                aria-pressed={tipo === valor}
                onClick={() => onTipo(valor)}
                className={`min-h-13 rounded-xl border px-3 font-semibold ${
                  tipo === valor
                    ? 'border-marca-600 bg-marca-50 text-marca-800'
                    : 'border-piedra-300 text-piedra-600'
                }`}
              >
                {etiqueta}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="mt-5 flex flex-col gap-1.5">
          <span className="font-semibold text-piedra-800">
            ¿Cómo te llamamos? <span className="font-normal text-piedra-500">(opcional)</span>
          </span>
          <input
            value={nombre}
            onChange={(e) => onNombre(e.target.value)}
            maxLength={60}
            placeholder="Ana"
            className="rounded-xl border border-piedra-300 px-3.5 py-2.5 focus:border-marca-500 focus:outline-none"
          />
          <span className="text-xs text-piedra-500">
            Si en la mesa piden varios, así sabemos de quién es cada plato.
          </span>
        </label>

        <label className="mt-5 flex flex-col gap-1.5">
          <span className="font-semibold text-piedra-800">
            Nota para la cocina <span className="font-normal text-piedra-500">(opcional)</span>
          </span>
          <textarea
            value={nota}
            onChange={(e) => onNota(e.target.value)}
            rows={2}
            placeholder="Todo junto, por favor…"
            className="rounded-xl border border-piedra-300 px-3.5 py-2.5 focus:border-marca-500 focus:outline-none"
          />
        </label>
      </div>

      <footer className="border-t border-piedra-200 p-5">
        {error && (
          <p
            role="alert"
            className="mb-3 rounded-lg bg-cancelado-suave px-3 py-2 text-sm text-cancelado"
          >
            {error}
          </p>
        )}

        <div className="mb-3 flex items-center justify-between">
          <span className="font-semibold text-piedra-700">Total</span>
          <span className="cifras text-2xl font-bold text-piedra-900">{dinero(total, moneda)}</span>
        </div>

        <button
          onClick={onEnviar}
          disabled={enviando || carrito.length === 0}
          className="min-h-14 w-full rounded-xl text-base font-semibold disabled:opacity-40"
          style={{
            background: 'var(--marca-pura, var(--color-marca-700))',
            color: 'var(--tinta-marca, #ffffff)',
          }}
        >
          {enviando ? 'Enviando…' : 'Enviar el pedido'}
        </button>

        <p className="mt-2 text-center text-xs text-piedra-500">
          Se paga al final, con el personal.
        </p>
      </footer>
    </Hoja>
  )
}

/** Pantalla completa con cabecera y salida, que es como se usan las dos hojas. */
function Hoja({
  titulo,
  cerrar,
  onCerrar,
  children,
}: {
  titulo: string
  cerrar: string
  onCerrar: () => void
  children: React.ReactNode
}) {
  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar()
    window.addEventListener('keydown', alPulsar)
    return () => window.removeEventListener('keydown', alPulsar)
  }, [onCerrar])

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 34 }}
      className="fixed inset-0 z-50 flex flex-col bg-white"
    >
      <header className="flex items-center justify-between border-b border-piedra-200 px-5 py-4">
        <h2 className="text-lg font-bold text-piedra-900">{titulo}</h2>
        {/* El área táctil llega a 44 px sin crecer de tamaño visual: el margen
            negativo se come el relleno, así que la cabecera no se mueve. */}
        <button
          onClick={onCerrar}
          className="-my-2 -mr-2 flex min-h-11 items-center px-2 font-medium text-piedra-500"
        >
          {cerrar}
        </button>
      </header>
      {children}
    </motion.div>
  )
}

function ContadorPub({
  valor,
  onCambio,
  minimo = 1,
}: {
  valor: number
  onCambio: (v: number) => void
  minimo?: number
}) {
  return (
    <div className="flex shrink-0 items-center gap-1 rounded-xl border border-piedra-300">
      <button
        onClick={() => onCambio(Math.max(minimo, valor - 1))}
        aria-label="Quitar uno"
        className="flex h-11 w-11 items-center justify-center text-xl font-bold text-piedra-600"
      >
        −
      </button>
      <span className="cifras w-7 text-center font-bold text-piedra-900">{valor}</span>
      <button
        onClick={() => onCambio(valor + 1)}
        aria-label="Añadir uno"
        className="flex h-11 w-11 items-center justify-center text-xl font-bold text-piedra-600"
      >
        +
      </button>
    </div>
  )
}

function Cargando() {
  return (
    <div className="min-h-dvh bg-piedra-50">
      <div className="h-44 animate-pulse bg-piedra-200" />
      <div className="mx-auto max-w-2xl px-5 pt-8">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="mb-4 h-20 animate-pulse rounded-lg bg-piedra-200" />
        ))}
      </div>
    </div>
  )
}

function Centrado({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="carta-del-local flex min-h-dvh flex-col items-center justify-center bg-piedra-50 p-6 text-center">
      <h1 className="text-xl font-bold text-piedra-900">{titulo}</h1>
      <p className="mt-2 max-w-sm text-piedra-500">{texto}</p>
    </div>
  )
}
