/**
 * Accesso alla blockchain dal Backend: SOLO letture e transazioni del relayer (D-18).
 * Conio, revoca, riemissione e burn li firma MetaMask nel Frontend.
 */
export class ISmartContractCertiChain {
  /** Indirizzi in minuscolo dei due contratti. @type {{ CertiChain: string, MultiSigGovernance: string }} */
  indirizzi;
  /** Blocco da cui iniziare a leggere gli eventi. @type {number} */
  bloccoDeploy;

  /** Controlla chainId e presenza dei contratti. Lancia ErroreRete se la rete è quella sbagliata. */
  async verificaRete() { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<{ sogliaQuorum: number, garanti: string[] }>} m e gli n Garanti, fissati al deploy */
  async configurazione() { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<{ numero: number, timestamp: number }>} ultimo blocco */
  async ultimoBlocco() { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<number>} 0 = non esiste, 1 = VALID, 2 = REVOKED, 3 = BURNED_GDPR */
  async getStato(certificateId) { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<string | null>} wallet in minuscolo, null se il token non esiste */
  async getCertificateOwner(certificateId) { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<{ issuer: string, saltedHash: string, tokenId: string, timestamp: number }>} */
  async getCertificato(certificateId) { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<boolean>} */
  async enteAccreditato(walletAddress) { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<boolean>} */
  async propostaEseguita(propostaId) { throw new Error('Metodo non implementato'); }
  /** @returns {Promise<'SCONOSCIUTA' | 'IN_ATTESA' | 'RIUSCITA' | 'FALLITA'>} */
  async statoTransazione(txHash) { throw new Error('Metodo non implementato'); }
  /** Eventi dei due contratti, in ordine. @returns {Promise<{ nome: string, dati: object, txHash: string }[]>} */
  async leggiEventi(daBlocco, aBlocco) { throw new Error('Metodo non implementato'); }
  /** Invia la proposta al Multi-Sig senza attendere la conferma. @returns {Promise<string>} txHash */
  async eseguiProposta(proposta, firme) { throw new Error('Metodo non implementato'); }
}
