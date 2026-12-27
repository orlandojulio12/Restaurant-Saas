import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import QrImprimibles from '../ajustes/QrImprimibles'
import { gestionPlazoleta } from './clientePlazoleta'
import { useSesionPlazoleta } from './useSesionPlazoleta'

/** La hoja de QR de las mesas compartidas: llevan a la carta del lote. */
export default function QrPlazoleta() {
  const { sesion } = useSesionPlazoleta()
  const { data, isLoading } = useQuery({
    queryKey: ['plazoleta', 'mesas'],
    queryFn: gestionPlazoleta.mesas,
  })

  const slug = sesion!.food_court.slug
  const construirUrl = useCallback(
    (qr: string) => `${window.location.origin}/p/${slug}?mesa=${qr}`,
    [slug],
  )

  return (
    <QrImprimibles
      mesas={data ?? []}
      cargando={isLoading}
      construirUrl={construirUrl}
      titulo={sesion!.food_court.name}
      volver={{ a: '/plazoleta/mesas', texto: '← Volver a mesas' }}
      dondeCrearlas="Mesas"
      introduccion="Imprime, recorta y pega uno en cada mesa. Al escanearlo, el cliente verá las cartas de todos los locales."
      aviso="La carta del lote llega pronto: si pegas los QR hoy, todavía llevan a la portada."
    />
  )
}
