// Tabella rimozione_pendente: chiavi KMS e file IPFS ancora da distruggere (§3.3, regola 5).
import { env } from '../../config/env.js';
import { decifra } from '../cifratura.js';
import { db } from '../pool.js';
import { daRiga } from './righe.js';

/** Copia i riferimenti dal certificato. Va chiamata nella stessa transazione che poi li cancella. */
export async function inserisciDaCertificato(certificateId, richiestaGdprId, client) {
  await client.query(
    `INSERT INTO rimozione_pendente (key_id_kms, cid_ipfs, richiesta_gdpr_id)
     SELECT key_id_kms, cid_ipfs, $2 FROM certificato
      WHERE certificate_id = $1 AND (key_id_kms IS NOT NULL OR cid_ipfs IS NOT NULL)`,
    [certificateId, richiestaGdprId]
  );
}

export async function elenca(client = db) {
  const { rows } = await client.query(
    `SELECT id, key_id_kms, ${decifra('cid_ipfs', '$1')} AS cid_ipfs, richiesta_gdpr_id, kms_fatto, ipfs_fatto
       FROM rimozione_pendente ORDER BY creato_il`,
    [env.PGCRYPTO_KEY]
  );
  return rows.map(daRiga);
}

export async function segnaKmsFatto(id, client = db) {
  await client.query('UPDATE rimozione_pendente SET kms_fatto = true WHERE id = $1', [id]);
}

export async function segnaIpfsFatto(id, client = db) {
  await client.query('UPDATE rimozione_pendente SET ipfs_fatto = true WHERE id = $1', [id]);
}

export async function segnaFallita(id, client = db) {
  await client.query('UPDATE rimozione_pendente SET tentativi = tentativi + 1 WHERE id = $1', [id]);
}

export async function elimina(id, client) {
  await client.query('DELETE FROM rimozione_pendente WHERE id = $1 AND kms_fatto AND ipfs_fatto', [id]);
}
