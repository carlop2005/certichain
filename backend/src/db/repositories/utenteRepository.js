// Tabella utente (con i dati dell'ente, se il ruolo è ISSUER). Solo SQL, nessuna regola di business.
// Ogni funzione accetta come ultimo argomento il client di una transazione.
import { db } from '../pool.js';
import { daRiga } from './righe.js';

const SELEZIONE = `
  SELECT u.id, u.wallet_address, u.ruolo, u.nonce_auth, u.nonce_scadenza, u.attivo,
         e.stato_accreditamento, e.denominazione_ufficiale -- NULL se non è un ente
    FROM utente u
    LEFT JOIN ente_emittente e ON e.id = u.id`;

export async function trovaPerWallet(walletAddress, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE u.wallet_address = $1`, [walletAddress]);
  return daRiga(rows[0]);
}

export async function trovaPerId(id, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE u.id = $1`, [id]);
  return daRiga(rows[0]);
}

/**
 * Restituisce il nonce ancora valido oppure, se manca o è scaduto, salva quello nuovo.
 * È un solo UPDATE: due richieste contemporanee ricevono lo stesso nonce.
 * La scadenza è arrotondata ai millisecondi, la precisione delle date JavaScript e del messaggio firmato.
 */
export async function ottieniNonce(id, nuovoNonce, durataMinuti, client = db) {
  const { rows } = await client.query(
    `UPDATE utente
        SET nonce_auth     = CASE WHEN nonce_scadenza > now() THEN nonce_auth ELSE $2 END,
            nonce_scadenza = CASE WHEN nonce_scadenza > now() THEN nonce_scadenza
                                  ELSE date_trunc('milliseconds', now()) + make_interval(mins => $3) END
      WHERE id = $1
  RETURNING nonce_auth, nonce_scadenza`,
    [id, nuovoNonce, durataMinuti]
  );
  return rows[0] ? { nonce: rows[0].nonce_auth, nonceScadenza: rows[0].nonce_scadenza } : null;
}

/** Consuma il nonce. Restituisce true a una sola richiesta, anche se ne arrivano due insieme. */
export async function consumaNonce(id, nonce, client = db) {
  const { rowCount } = await client.query(
    `UPDATE utente
        SET nonce_auth = NULL, nonce_scadenza = NULL
      WHERE nonce_auth = $1 AND id = $2 AND nonce_scadenza > now() AND attivo
  RETURNING id`,
    [nonce, id]
  );
  return rowCount === 1;
}

/**
 * Riserva un wallet fino alla fine della transazione: registrazione, accreditamento e recovery
 * contemporanei sullo stesso indirizzo aspettano il proprio turno.
 */
export async function bloccaWallet(walletAddress, client) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [walletAddress]);
}

/** Un wallet è in uso se appartiene a un utente o è il nuovo wallet di un recovery attivo (§5.3). */
export async function walletInUso(walletAddress, client) {
  const { rows } = await client.query(
    `SELECT EXISTS (SELECT 1 FROM utente WHERE wallet_address = $1)
         OR EXISTS (SELECT 1 FROM richiesta_recovery WHERE nuovo_wallet = $1 AND stato IN ('PENDING','IN_CORSO')) AS in_uso`,
    [walletAddress]
  );
  return rows[0].in_uso;
}

export async function inserisci({ walletAddress, ruolo, attivo }, client) {
  const { rows } = await client.query('INSERT INTO utente (wallet_address, ruolo, attivo) VALUES ($1, $2, $3) RETURNING id', [
    walletAddress,
    ruolo,
    attivo,
  ]);
  return rows[0].id;
}

/** Fine del recovery: cambia il wallet e annulla un eventuale nonce emesso per quello vecchio. */
export async function cambiaWallet(id, walletAddress, client) {
  await client.query(
    'UPDATE utente SET wallet_address = $2, nonce_auth = NULL, nonce_scadenza = NULL WHERE id = $1',
    [id, walletAddress]
  );
}

/** Elimina l'utente e, a cascata, i dati del suo ruolo. */
export async function elimina(id, client) {
  await client.query('DELETE FROM utente WHERE id = $1', [id]);
}

export async function eliminaNonceScaduti(client = db) {
  await client.query('UPDATE utente SET nonce_auth = NULL, nonce_scadenza = NULL WHERE nonce_scadenza < now()');
}

/** Contatti dei Garanti attivi, per gli avvisi. */
export async function garantiAttivi(client = db) {
  const { rows } = await client.query(
    `SELECT u.wallet_address, g.email_istituzionale FROM membro_garante g JOIN utente u ON u.id = g.id WHERE u.attivo`
  );
  return rows.map(daRiga);
}
