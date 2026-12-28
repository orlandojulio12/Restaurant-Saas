/**
 * El logo del restaurante en el armazón. Sin logo subido, sus iniciales: el
 * panel tiene que decir de qué local es, no qué producto lo hace.
 */
export function LogoDelLocal({ nombre, logo }: { nombre: string; logo: string | null }) {
  if (logo) {
    return <img src={logo} alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-[10px] bg-white object-cover" />
  }

  const iniciales = nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')

  return (
    <span
      aria-hidden
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-marfil font-display text-sm font-bold text-verde"
    >
      {iniciales}
    </span>
  )
}
