/**
 * La marca del producto. Va en la portada, la entrada y el armazón de los
 * paneles; nunca en la carta del QR, que es del restaurante.
 *
 * La geometría es la de `marca/talva/svg/` en la raíz del repositorio, que es la
 * fuente. Aquí se dibuja en `currentColor` para que el mismo componente sirva
 * en verde sobre marfil y en marfil sobre verde sin dos copias.
 */

const SIMBOLO = [
  'M0 16V11A11 11 0 0 1 11 0H37A11 11 0 0 1 48 11V16H29.657A6 6 0 0 0 18.343 16Z',
  'M0 20H18.343A6 6 0 0 0 22 23.657V48H11A11 11 0 0 1 0 37Z',
  'M48 20V37A11 11 0 0 1 37 48H26V23.657A6 6 0 0 0 29.657 20Z',
]

/** El punto champaña: el único detalle de color que lleva la marca. */
const CHAMPANA = '#C2A878'

function Simbolo({ punto }: { punto: boolean }) {
  return (
    <g fill="currentColor">
      {SIMBOLO.map((d) => (
        <path key={d} d={d} />
      ))}
      {punto && <circle cx="24" cy="18" r="2.6" fill={CHAMPANA} />}
    </g>
  )
}

function Palabra() {
  return (
    <>
      <g fill="none" stroke="currentColor" strokeWidth="7">
        <path d="M5.5 2V40" />
        <path d="M0 15.5H16" />
        <circle cx="32" cy="26" r="10.5" />
        <path d="M42.5 12V40" />
        <path d="M55.5 0V40" />
        <circle cx="108" cy="26" r="10.5" />
        <path d="M118.5 12V40" />
      </g>
      <path fill="currentColor" d="M63 12H70.125L76 29.5L81.875 12H89L79.6 40H72.4Z" />
    </>
  )
}

type Props = {
  /** Alto en píxeles; el ancho sale de la proporción. */
  alto?: number
  className?: string
  /** Sin el punto: para tamaños pequeños, donde se empasta. */
  sinPunto?: boolean
}

/** Imagotipo horizontal: símbolo y palabra. La forma principal. */
export function ImagotipoTalva({ alto = 32, className, sinPunto }: Props) {
  // La compacta (sin punto) acerca la palabra al símbolo: 180 de ancho en vez de 184.
  const ancho = sinPunto ? 180 : 184
  return (
    <svg
      viewBox={`0 0 ${ancho} 48`}
      height={alto}
      width={(alto * ancho) / 48}
      role="img"
      aria-label="Talva"
      className={className}
    >
      <Simbolo punto={!sinPunto} />
      <g transform={sinPunto ? 'translate(58 8)' : 'translate(62 8)'}>
        <Palabra />
      </g>
    </svg>
  )
}

/** Isotipo solo. Si va sin texto al lado, que alguien le dé nombre. */
export function IsotipoTalva({ alto = 32, className, sinPunto }: Props) {
  return (
    <svg viewBox="0 0 48 48" height={alto} width={alto} aria-hidden className={className}>
      <Simbolo punto={!sinPunto} />
    </svg>
  )
}
