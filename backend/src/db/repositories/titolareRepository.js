// Tabella titolare. Nome, cognome e codice fiscale sono cifrati; si cerca solo con l'indice cieco.
import { env } from '../../config/env.js';
import { cifra, decifra, hmacCodiceFiscale } from '../cifratura.js';
import { db } from '../pool.js';
import { daRiga } from './righe.js';

const SELEZIONE = `
  SELECT t.id, ${decifra('t.nome', '$2')} AS nome, ${decifra('t.cognome', '$2')} AS cognome, u.wallet_address
    FROM titolare t
    JOIN utente u ON u.id = t.id`;

export async function trovaPerCodiceFiscale(codiceFiscale, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE t.codice_fiscale_hmac = ${hmacCodiceFiscale('$1', '$3')}`, [
    codiceFiscale,
    env.PGCRYPTO_KEY,
    env.CF_HMAC_KEY,
  ]);
  return daRiga(rows[0]);
}

export async function trovaPerId(id, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE t.id = $1`, [id, env.PGCRYPTO_KEY]);
  return daRiga(rows[0]);
}

/**
 * Blocca lo studente fino alla fine della transazione. Emissione, recovery e GDPR lo fanno per primi:
 * così i controlli incrociati ("nessun recovery in corso" ecc.) restano veri fino al salvataggio.
 */
export async function blocca(id, client) {
  await client.query('SELECT 1 FROM titolare WHERE id = $1 FOR UPDATE', [id]);
}

export async function inserisci({ id, nome, cognome, codiceFiscale }, client) {
  await client.query(
    `INSERT INTO titolare (id, nome, cognome, codice_fiscale, codice_fiscale_hmac)
     VALUES ($1, ${cifra('$2', '$5')}, ${cifra('$3', '$5')}, ${cifra('$4', '$5')}, ${hmacCodiceFiscale('$4', '$6')})`,
    [id, nome, cognome, codiceFiscale, env.PGCRYPTO_KEY, env.CF_HMAC_KEY]
  );
}

/** Elimina l'account se non resta nessun certificato (D-12). Restituisce true se è stato eliminato. */
export async function eliminaSeSenzaCertificati(id, client) {
  const { rowCount } = await client.query(
    'DELETE FROM utente WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM certificato WHERE titolare_id = $1)',
    [id]
  );
  return rowCount === 1;
}
