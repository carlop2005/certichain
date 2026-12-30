// Tabella ente_emittente, insieme alla riga di utente con lo stesso id.
import { db } from '../pool.js';
import { daRiga } from './righe.js';

const SELEZIONE = `
  SELECT e.id, e.denominazione_ufficiale, e.codice_ateneo, e.contatto_istituzionale, e.stato_accreditamento,
         e.data_compromissione_chiavi, u.wallet_address
    FROM ente_emittente e
    JOIN utente u ON u.id = e.id`;

export async function trovaPerId(id, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE e.id = $1`, [id]);
  return daRiga(rows[0]);
}

export async function trovaPerWallet(walletAddress, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE u.wallet_address = $1`, [walletAddress]);
  return daRiga(rows[0]);
}

export async function elenca(stato, client = db) {
  const { rows } = await client.query(
    `${SELEZIONE} WHERE $1::stato_ente IS NULL OR e.stato_accreditamento = $1::stato_ente ORDER BY e.denominazione_ufficiale`,
    [stato ?? null]
  );
  return rows.map(daRiga);
}

/** Come bloccaWallet: due richieste contemporanee per lo stesso ateneo aspettano il proprio turno. */
export async function bloccaCodice(codiceAteneo, client) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))', [codiceAteneo]);
}

/**
 * Situazione di un codice ateneo.
 * @returns {Promise<{ accreditato: boolean, conPropostaAttiva: boolean }>}
 */
export async function situazioneCodice(codiceAteneo, client) {
  const { rows } = await client.query(
    `SELECT COALESCE(bool_or(e.stato_accreditamento = 'ISSUER'), false) AS accreditato,
            COALESCE(bool_or(e.stato_accreditamento = 'PENDING' AND p.proposta_id IS NOT NULL), false) AS con_proposta_attiva
       FROM ente_emittente e
       LEFT JOIN proposta_governance p
         ON p.ente_id = e.id AND p.tipo_azione = 'ACCREDITAMENTO' AND p.stato IN ('PENDING','APPROVED')
      WHERE e.codice_ateneo = $1`,
    [codiceAteneo]
  );
  return daRiga(rows[0]);
}

export async function inserisci({ id, denominazioneUfficiale, codiceAteneo, contattoIstituzionale }, client) {
  await client.query(
    `INSERT INTO ente_emittente (id, denominazione_ufficiale, codice_ateneo, contatto_istituzionale)
     VALUES ($1, $2, $3, $4)`,
    [id, denominazioneUfficiale, codiceAteneo, contattoIstituzionale]
  );
}

/** Nuova richiesta di un ateneo già respinto: si riusa la riga ancora PENDING (§5.4). */
export async function aggiornaRichiesta({ id, denominazioneUfficiale, codiceAteneo, contattoIstituzionale }, client) {
  await client.query(
    `UPDATE ente_emittente SET denominazione_ufficiale = $2, codice_ateneo = $3, contatto_istituzionale = $4
      WHERE id = $1 AND stato_accreditamento = 'PENDING'`,
    [id, denominazioneUfficiale, codiceAteneo, contattoIstituzionale]
  );
}

/** PENDING → ISSUER. Restituisce false se l'evento era già stato elaborato. */
export async function accredita(id, client) {
  const { rowCount } = await client.query(
    "UPDATE ente_emittente SET stato_accreditamento = 'ISSUER' WHERE id = $1 AND stato_accreditamento = 'PENDING'",
    [id]
  );
  if (rowCount) await client.query('UPDATE utente SET attivo = true WHERE id = $1', [id]);
  return rowCount === 1;
}

/** → REVOKED. Restituisce false se l'evento era già stato elaborato. */
export async function revoca(id, dataCompromissione, client) {
  const { rowCount } = await client.query(
    `UPDATE ente_emittente SET stato_accreditamento = 'REVOKED', data_compromissione_chiavi = $2
      WHERE id = $1 AND stato_accreditamento <> 'REVOKED'`,
    [id, dataCompromissione]
  );
  if (rowCount) {
    await client.query('UPDATE utente SET attivo = false, nonce_auth = NULL, nonce_scadenza = NULL WHERE id = $1', [id]);
  }
  return rowCount === 1;
}

/** Elimina gli atenei mai accreditati che non hanno più proposte (J4). */
export async function eliminaSenzaProposte(client) {
  await client.query(
    `DELETE FROM utente u USING ente_emittente e
      WHERE e.id = u.id AND e.stato_accreditamento = 'PENDING'
        AND NOT EXISTS (SELECT 1 FROM proposta_governance p WHERE p.ente_id = e.id)`
  );
}
