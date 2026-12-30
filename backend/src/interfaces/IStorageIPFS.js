/** Archivio dei PDF cifrati (§1.3). */
export class IStorageIPFS {
  /** @param {Buffer} dati @returns {Promise<string>} cid */
  async caricaFileCifrato(dati) { throw new Error('Metodo non implementato'); }
  /** @param {string} cid @returns {Promise<Buffer>} */
  async scaricaFileCifrato(cid) { throw new Error('Metodo non implementato'); }
  /** Rimuove il file da tutti i nodi. @param {string} cid @returns {Promise<true>} */
  async rimuoviPinFile(cid) { throw new Error('Metodo non implementato'); }
}
