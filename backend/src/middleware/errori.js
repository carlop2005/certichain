// Formato unico degli errori HTTP (§6.5).
import { erroreSicuro, logger } from '../config/logger.js';
import { ErroreApi, nonTrovato } from '../utils/errori.js';

/** Nessuna rotta corrisponde al path richiesto. */
export function rottaInesistente() {
  throw nonTrovato();
}

// Express riconosce un gestore di errori dai 4 parametri: "next" deve restare anche se non è usato.
// eslint-disable-next-line no-unused-vars
export function gestoreErrori(errore, req, res, next) {
  const daInviare = traduci(errore, req);
  res.status(daInviare.stato).json({
    errore: {
      codice: daInviare.codice,
      messaggio: daInviare.message,
      dettagli: daInviare.dettagli,
      requestId: req.requestId,
    },
  });
}

function traduci(errore, req) {
  if (errore instanceof ErroreApi) return errore;
  // Errori di express.json(): JSON malformato, body troppo grande, codifica non supportata.
  if (errore.type && errore.status >= 400 && errore.status < 500) {
    return new ErroreApi(400, 'VALIDAZIONE', 'Il corpo della richiesta non è un JSON valido.');
  }
  // Il dettaglio resta nel log; al client arriva solo il requestId per ritrovarlo.
  logger.error({ requestId: req.requestId, errore: erroreSicuro(errore) }, 'Errore imprevisto');
  return new ErroreApi(500, 'ERRORE_INTERNO', 'Si è verificato un errore imprevisto.');
}
