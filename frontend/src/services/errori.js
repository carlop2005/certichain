// Errori con un messaggio già pronto per l'utente.

/** Risposta di errore del Backend (§6.5), oppure Backend irraggiungibile (codice "RETE"). */
export class ErroreBackend extends Error {
  constructor({ codice, messaggio, dettagli = [], stato = 0 }) {
    super(messaggio);
    this.name = 'ErroreBackend';
    this.codice = codice;
    this.dettagli = dettagli;
    this.stato = stato;
  }
}

/** Problema con MetaMask. "FIRMA_RIFIUTATA" significa che di sicuro non è stato inviato nulla. */
export class ErroreWallet extends Error {
  constructor(codice, messaggio) {
    super(messaggio);
    this.name = 'ErroreWallet';
    this.codice = codice;
  }
}

/** Nessun nodo blockchain ha risposto. Mai confonderlo con "certificato inesistente" (§6.6). */
export class ErroreRete extends Error {
  constructor(messaggio = 'La blockchain non risponde: controlla la connessione e riprova.') {
    super(messaggio);
    this.name = 'ErroreRete';
  }
}

/** Il contratto ha rifiutato l'operazione. "nome" è l'errore di §4.3, es. "NonEmittenteOriginale". */
export class ErroreContratto extends Error {
  constructor(nome) {
    super(MESSAGGI_CONTRATTO[nome] ?? 'La blockchain ha rifiutato l’operazione.');
    this.name = 'ErroreContratto';
    this.nome = nome;
  }
}

const MESSAGGI_CONTRATTO = {
  AccessControlUnauthorizedAccount: 'Il wallet collegato non è di un ateneo accreditato.',
  BatchNonValido: 'Si possono cancellare da 1 a 50 certificati alla volta.',
  CertificatoGiaEsistente: 'Questo certificato è già registrato sulla blockchain.',
  CertificatoInesistente: 'Il certificato non esiste sulla blockchain.',
  DeadlineSuperata: 'È passato troppo tempo dalla preparazione: ripeti l’emissione.',
  IndirizzoNonValido: 'Il wallet di destinazione non è valido o è lo stesso di prima.',
  NonAutorizzato: 'Il wallet collegato non è autorizzato per questo certificato.',
  NonEmittenteOriginale: 'Solo l’ateneo che ha emesso il certificato può revocarlo.',
  StatoNonValido: 'Il certificato non è più nello stato giusto: aggiorna la pagina.',
};

/** Testo da mostrare per qualunque errore. Gli errori non previsti non mostrano dettagli tecnici. */
export function testoErrore(errore) {
  const previsto = [ErroreBackend, ErroreWallet, ErroreRete, ErroreContratto].some((classe) => errore instanceof classe);
  if (!previsto) {
    console.error(errore);
    return 'Si è verificato un errore imprevisto. Riprova.';
  }
  const dettagli = (errore.dettagli ?? []).map(({ campo, problema }) => `${campo}: ${problema}`).join('; ');
  return dettagli ? `${errore.message} (${dettagli})` : errore.message;
}
