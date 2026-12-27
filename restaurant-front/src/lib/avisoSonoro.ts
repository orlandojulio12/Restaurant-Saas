import { useRef } from 'react'

/**
 * Aviso sonoro para lo que acaba de entrar: un pedido en cocina, una llamada en sala.
 *
 * Se sintetiza con WebAudio en lugar de cargar un archivo: son dos tonos, y así
 * no depende de que un mp3 esté servido ni de la caché.
 */
export function useAvisoSonoro() {
  const contexto = useRef<AudioContext | null>(null)

  return () => {
    try {
      contexto.current ??= new AudioContext()
      const ctx = contexto.current

      // Los navegadores suspenden el audio hasta que alguien interactúa.
      if (ctx.state === 'suspended') void ctx.resume()

      const ahora = ctx.currentTime

      for (const [i, frecuencia] of [880, 1320].entries()) {
        const osc = ctx.createOscillator()
        const vol = ctx.createGain()

        osc.frequency.value = frecuencia
        osc.type = 'sine'
        vol.gain.setValueAtTime(0.0001, ahora + i * 0.18)
        vol.gain.exponentialRampToValueAtTime(0.25, ahora + i * 0.18 + 0.02)
        vol.gain.exponentialRampToValueAtTime(0.0001, ahora + i * 0.18 + 0.16)

        osc.connect(vol).connect(ctx.destination)
        osc.start(ahora + i * 0.18)
        osc.stop(ahora + i * 0.18 + 0.18)
      }
    } catch {
      // Sin audio disponible la pantalla sigue funcionando igual.
    }
  }
}
