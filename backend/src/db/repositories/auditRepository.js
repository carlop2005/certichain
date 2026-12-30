// Tabella audit_log.
import { db } from '../pool.js';
import { daRiga } from './righe.js';

/** @param {{ certificateId: string, operatoreWallet: string, operatoreId?: string, azione: string }} voce azione: valori di §6.5 */
export async function registra({ certificateId, operatoreWallet, operatoreId = null, azione }, client) {
  await client.query(
    'INSERT INTO audit_log (certificate_id, operatore_wallet, operatore_id, azione) VALUES ($1, $2, $3, $4)',
    [certificateId, operatoreWallet, operatoreId, azione]
  );
}

export async function elenca(certificateId, client = db) {
  const { rows } = await client.query(
    'SELECT operatore_wallet, operatore_id, azione, timestamp FROM audit_log WHERE certificate_id = $1 ORDER BY timestamp',
    [certificateId]
  );
  return rows.map(daRiga);
}
