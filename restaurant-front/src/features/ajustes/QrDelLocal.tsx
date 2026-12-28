import { useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { gestionAjustes } from '../../api/gestion'
import { useSesion } from '../auth/SesionContext'
import QrImprimibles from './QrImprimibles'

/** La hoja de QR de las mesas del restaurante. */
export default function QrDelLocal() {
  const { sesion } = useSesion()
  const { data, isLoading } = useQuery({ queryKey: ['mesas'], queryFn: gestionAjustes.mesas })

  const slug = sesion?.restaurante.slug ?? ''
  const construirUrl = useCallback(
    (qr: string) => `${window.location.origin}/m/${slug}?mesa=${qr}`,
    [slug],
  )

  return (
    <QrImprimibles
      mesas={data ?? []}
      cargando={isLoading}
      construirUrl={construirUrl}
      titulo={sesion?.restaurante.name ?? ''}
      volver={{ a: '/ajustes', texto: '← Volver a ajustes' }}
      dondeCrearlas="Ajustes"
    />
  )
}
