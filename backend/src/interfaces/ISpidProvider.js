/** Identità digitale (§1.3). */
export class ISpidProvider {
  /**
   * @param {string} asserzione
   * @returns {Promise<{ codiceFiscale: string, nome: string, cognome: string, jti: string }>}
   */
  async validaAsserzione(asserzione) { throw new Error('Metodo non implementato'); }
}
