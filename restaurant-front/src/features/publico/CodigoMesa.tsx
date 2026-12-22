import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { variablesDeMarca } from '../../lib/paleta'
import { falloDeMesa, publico, textoDeFallo } from './clientePublico'

const CIFRAS = 4
const VACIO = Array<string>(CIFRAS).fill('')

/**
 * Lo que ve quien llega a una mesa que ya abrió otro: cuatro casillas.
 *
 * También sale cuando no se pudo abrir por otra causa (sin señal, demasiadas
 * peticiones), y entonces lo dice en vez de culpar a una mesa abierta.
 */
export default function CodigoMesa({
  slug,
  codigoMesa,
  restaurante,
  mesa,
  falloAlAbrir,
  onEntrar,
  onReabrir,
}: {
  slug: string | undefined
  codigoMesa: string
  restaurante: { name: string; brand_color: string | null }
  mesa: string
  falloAlAbrir: unknown
  /** El código ya comprobado, con el estado de la mesa que devolvió. */
  onEntrar: (codigo: string, estado: unknown) => void
  onReabrir: () => void
}) {
  const [cifras, setCifras] = useState(VACIO)
  const casillas = useRef<(HTMLInputElement | null)[]>([])

  const comprobar = useMutation({
    mutationFn: async (code: string) =>
      (await publico.get<unknown>(`/menu/${slug}/mesa/${codigoMesa}`, { params: { code } })).data,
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

  const abierta = falloDeMesa(falloAlAbrir).tipo === 'abierta'

  return (
    <div style={variablesDeMarca(restaurante.brand_color)} className="min-h-dvh bg-piedra-50">
      <header
        className="px-5 py-6 text-center"
        style={{
          background: 'var(--marca-pura, var(--color-marca-700))',
          color: 'var(--tinta-marca, #ffffff)',
        }}
      >
        <p className="text-lg font-bold">{restaurante.name}</p>
        <p className="text-sm font-medium">Mesa {mesa}</p>
      </header>

      <main className="mx-auto max-w-sm px-5 py-8 text-center">
        <h1 className="text-xl font-bold text-piedra-900">
          {abierta ? 'Esta mesa ya está abierta' : 'No pudimos abrir la mesa'}
        </h1>
        <p className="mt-2 text-piedra-600">
          {abierta
            ? 'Escribe el código de 4 cifras. Lo tiene quien abrió la mesa, o el mesero.'
            : 'Revisa la conexión y vuelve a intentarlo. Si ya tienes el código, escríbelo.'}
        </p>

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
      </main>
    </div>
  )
}
