import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { falloDeMesa, publico, textoDeFallo } from './clientePublico'

const CIFRAS = 4
const VACIO = Array<string>(CIFRAS).fill('')

/**
 * Lo que sale en lugar de la cuenta de la mesa mientras este móvil no está
 * dentro. La carta no lo necesita: se ojea sin código.
 *
 * Tres casos: la cuenta se cerró (se vuelve a abrir solo con un toque), otro ya
 * abrió la mesa (cuatro casillas) o no se pudo abrir (se dice, en vez de culpar
 * a una mesa abierta).
 */
export default function CodigoMesa({
  base,
  codigoMesa,
  cerrada,
  falloAlAbrir,
  onEntrar,
  onReabrir,
}: {
  /** `/menu/{local}` o `/lote/{lote}`. */
  base: string
  codigoMesa: string
  /** El código que tenía este móvil dejó de valer. */
  cerrada: boolean
  /** Null mientras la apertura está en curso. */
  falloAlAbrir: unknown
  /** El código ya comprobado, con el estado de la mesa que devolvió. */
  onEntrar: (codigo: string, estado: unknown) => void
  onReabrir: () => void
}) {
  const [cifras, setCifras] = useState(VACIO)
  const casillas = useRef<(HTMLInputElement | null)[]>([])

  const comprobar = useMutation({
    mutationFn: async (code: string) =>
      (await publico.get<unknown>(`${base}/mesa/${codigoMesa}`, { params: { code } })).data,
    onSuccess: (estado, code) => onEntrar(code, estado),
    onError: () => {
      setCifras(VACIO)
      casillas.current[0]?.focus()
    },
  })

  const fallo = comprobar.isError ? falloDeMesa(comprobar.error) : null
  const bloqueado = fallo?.tipo === 'bloqueado'
  const minutos = fallo?.tipo === 'bloqueado' ? fallo.minutos : 0
  const { reset } = comprobar

  // Pasado el bloqueo las casillas vuelven solas, sin recargar.
  useEffect(() => {
    if (!minutos) return
    const t = setTimeout(reset, minutos * 60_000)
    return () => clearTimeout(t)
  }, [minutos, reset])

  function escribir(desde: number, texto: string) {
    let nuevas = texto.replace(/\D/g, '')
    // Teclear sobre una casilla llena sin seleccionarla llega como dos cifras.
    if (nuevas.length === 2 && cifras[desde]) nuevas = nuevas.replace(cifras[desde], '')
    // Pegar (o autorrellenar) el código entero vale desde cualquier casilla.
    const inicio = nuevas.length >= CIFRAS ? 0 : desde

    const siguiente = [...cifras]
    if (!nuevas) siguiente[desde] = ''
    nuevas
      .slice(0, CIFRAS - inicio)
      .split('')
      .forEach((cifra, i) => (siguiente[inicio + i] = cifra))
    setCifras(siguiente)

    if (!nuevas) return

    casillas.current[Math.min(inicio + nuevas.length, CIFRAS - 1)]?.focus()

    const completo = siguiente.join('')
    if (completo.length === CIFRAS && !comprobar.isPending) comprobar.mutate(completo)
  }

  if (cerrada) {
    return (
      <Panel
        titulo="La cuenta de esta mesa se cerró"
        texto="Si van a pedir algo más, abre la mesa de nuevo."
      >
        <button
          type="button"
          onClick={onReabrir}
          className="mt-6 min-h-13 w-full rounded-xl font-semibold"
          style={{
            background: 'var(--marca-pura, var(--color-marca-700))',
            color: 'var(--tinta-marca, #ffffff)',
          }}
        >
          Abrir la mesa de nuevo
        </button>
      </Panel>
    )
  }

  if (!falloAlAbrir) {
    return <Panel titulo="Abriendo la mesa…" texto="Un momento." />
  }

  const alAbrir = falloDeMesa(falloAlAbrir)
  const abierta = alAbrir.tipo === 'abierta'

  return (
    <Panel
      titulo={abierta ? 'Esta mesa ya está abierta' : 'No pudimos abrir la mesa'}
      texto={
        abierta
          ? 'Escribe el código de 4 cifras. Lo tiene quien abrió la mesa, o el mesero.'
          : textoDeFallo(
              alAbrir,
              'Revisa la conexión y vuelve a intentarlo. Si ya tienes el código, escríbelo.',
            )
      }
    >
      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault()
          const completo = cifras.join('')
          if (completo.length === CIFRAS && !comprobar.isPending) comprobar.mutate(completo)
        }}
      >
        <div className="flex justify-center gap-3">
          {cifras.map((cifra, i) => (
            <input
              key={i}
              ref={(nodo) => {
                casillas.current[i] = nodo
              }}
              value={cifra}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              autoFocus={i === 0}
              disabled={bloqueado}
              readOnly={comprobar.isPending}
              aria-label={`Cifra ${i + 1} del código`}
              onFocus={(e) => e.target.select()}
              onChange={(e) => escribir(i, e.target.value)}
              onPaste={(e) => {
                e.preventDefault()
                escribir(i, e.clipboardData.getData('text'))
              }}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !cifra && i > 0) {
                  e.preventDefault()
                  escribir(i - 1, '')
                  casillas.current[i - 1]?.focus()
                }
              }}
              className="cifras h-16 w-14 rounded-xl border border-piedra-300 bg-white text-center text-3xl
                         font-bold text-piedra-900 focus:border-marca-600 focus:outline-none
                         focus:ring-2 focus:ring-marca-600 disabled:opacity-40"
            />
          ))}
        </div>

        {fallo && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-cancelado-suave px-3 py-2 text-sm text-cancelado"
          >
            {textoDeFallo(fallo, 'No pudimos comprobar el código. Inténtalo otra vez.')}
          </p>
        )}

        <button
          type="submit"
          disabled={bloqueado || comprobar.isPending || cifras.join('').length < CIFRAS}
          className="mt-5 min-h-13 w-full rounded-xl font-semibold disabled:opacity-40"
          style={{
            background: 'var(--marca-pura, var(--color-marca-700))',
            color: 'var(--tinta-marca, #ffffff)',
          }}
        >
          {comprobar.isPending ? 'Comprobando…' : 'Entrar a la mesa'}
        </button>
      </form>

      <button
        type="button"
        onClick={onReabrir}
        className="mt-3 min-h-11 px-3 text-sm font-medium text-piedra-600 underline"
      >
        {abierta ? '¿La mesa está libre? Volver a intentar' : 'Volver a intentar'}
      </button>
    </Panel>
  )
}

function Panel({
  titulo,
  texto,
  children,
}: {
  titulo: string
  texto: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex-1 overflow-y-auto px-5 py-8">
      <div className="mx-auto max-w-sm text-center">
        <h3 className="text-xl font-bold text-piedra-900">{titulo}</h3>
        <p className="mt-2 text-piedra-600">{texto}</p>
        {children}
      </div>
    </div>
  )
}
