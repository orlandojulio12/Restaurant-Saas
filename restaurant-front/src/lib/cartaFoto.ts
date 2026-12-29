/**
 * Interruptor de la carta desde foto.
 *
 * Apagada, la función se sigue viendo —en Menú, en la portada y en los
 * planes— pero como «Próximamente», y su pantalla no deja subir nada. Está
 * así porque cada lectura la paga la plataforma y la cuenta de la API de
 * Claude no tiene saldo todavía.
 *
 * Para encenderla: cargar crédito en la cuenta de Anthropic, comprobar que
 * `ANTHROPIC_API_KEY` sigue en el servidor y poner esto en `true`.
 */
export const CARTA_FOTO_ACTIVA = false

/** Cómo se anuncia en las listas de funciones de cada plan. */
export const NOMBRE_CARTA_FOTO = CARTA_FOTO_ACTIVA ? 'Carta desde una foto' : 'Carta desde una foto (próximamente)'
