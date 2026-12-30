// Log in formato JSON. REGOLA (§6.7): mai codice fiscale, nomi, Salt, CID, chiavi, JWT, asserzioni o firme.
import pino from 'pino';
import { env } from './env.js';

export const logger = pino({ level: env.NODE_ENV === 'test' ? 'silent' : 'info' });

/**
 * Riduce un errore ai soli campi sicuri. Gli errori di pg hanno anche "detail" e "where",
 * che possono contenere i valori della riga: non si registrano mai.
 * @param {Error & { code?: string }} errore
 */
export function erroreSicuro(errore) {
  return { nome: errore.name, codice: errore.code, stack: errore.stack };
}
