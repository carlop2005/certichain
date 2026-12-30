// Tabella asserzione_spid_usata: ogni asserzione SPID vale una sola volta.
import { db } from '../pool.js';

export async function giaUsata(jti, client = db) {
  const { rowCount } = await client.query('SELECT 1 FROM asserzione_spid_usata WHERE jti = $1', [jti]);
  return rowCount > 0;
}

/**
 * Restituisce false se un'altra richiesta l'ha appena usata.
 * L'asserzione dura al massimo 15 minuti: dopo questo tempo la riga non serve più.
 */
export async function consuma(jti, client) {
  const { rowCount } = await client.query(
    "INSERT INTO asserzione_spid_usata (jti, scade_il) VALUES ($1, now() + interval '15 minutes') ON CONFLICT DO NOTHING",
    [jti]
  );
  return rowCount === 1;
}

export async function eliminaScadute(client = db) {
  await client.query('DELETE FROM asserzione_spid_usata WHERE scade_il < now()');
}
