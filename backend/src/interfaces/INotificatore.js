/** Invio delle PEC (§1.3). */
export class INotificatore {
  /** @param {{ destinatario: string, oggetto: string, testo: string }} messaggio @returns {Promise<void>} */
  async invia(messaggio) { throw new Error('Metodo non implementato'); }
}
