import type { AudienciaPlan } from '../../api/tipos'

export const TIPO_CUENTA: Record<AudienciaPlan, string> = {
  restaurant: 'Restaurante',
  food_court: 'Plazoleta',
}

export const CICLO: Record<string, string> = { monthly: 'Mensual', yearly: 'Anual' }

/** Fecha de calendario del backend ('2027-01-31'), sin que ninguna zona la corra un día. */
export function fecha(dia: string | null | undefined): string {
  if (!dia) return '—'
  const iso = dia.length === 10 ? `${dia}T12:00:00Z` : dia
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: dia.length === 10 ? 'UTC' : undefined }).format(new Date(iso))
}

/** La plataforma cobra en pesos: los planes no tienen moneda propia. */
export function pesos(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n)
}
