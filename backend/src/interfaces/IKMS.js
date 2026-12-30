/** Gestore delle chiavi AES-256 (§1.3). In produzione si scrive un'altra classe che estende questa. */
export class IKMS {
  /** @param {string} certId @returns {Promise<string>} keyId */
  async generaChiaveAES(certId) { throw new Error('Metodo non implementato'); }
  /** @param {string} keyId @returns {Promise<Buffer>} 32 byte */
  async recuperaChiaveAES(keyId) { throw new Error('Metodo non implementato'); }
  /** @param {string} keyId @returns {Promise<true>} anche se la chiave non esiste più */
  async distruggiChiaveAES(keyId) { throw new Error('Metodo non implementato'); }
}
