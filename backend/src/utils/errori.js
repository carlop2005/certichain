/** Errore previsto dal contratto API: il middleware errori lo trasforma nel formato unico di §6.5. */
export class ErroreApi extends Error {
  /**
   * @param {number} stato codice HTTP
   * @param {string} codice codice stabile usato dal Frontend, es. "WALLET_NON_CENSITO"
   * @param {string} messaggio testo per l'utente
   * @param {{ campo: string, problema: string }[]} [dettagli]
   */
  constructor(stato, codice, messaggio, dettagli = []) {
    super(messaggio);
    this.name = 'ErroreApi';
    this.stato = stato;
    this.codice = codice;
    this.dettagli = dettagli;
  }
}

/** Il Backend è collegato alla rete sbagliata, o la rete locale è stata azzerata (§5.9): deve fermarsi. */
export class ErroreRete extends Error {
  name = 'ErroreRete';
}

export const nonTrovato = () => new ErroreApi(404, 'NON_TROVATO', 'Risorsa non trovata.');
export const servizioNonDisponibile = () =>
  new ErroreApi(503, 'SERVIZIO_NON_DISPONIBILE', 'Servizio momentaneamente non disponibile, riprova tra poco.');
