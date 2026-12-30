// Tabella sincronizzazione_blockchain: ultimo blocco letto per ciascun contratto.
import { db } from '../pool.js';

/** Ultimo blocco elaborato per tutti i contratti indicati, oppure null alla prima esecuzione. */
export async function ultimoBlocco(contratti, client = db) {
  const { rows } = await client.query(
    'SELECT min(ultimo_blocco) AS blocco, count(*) AS quanti FROM sincronizzazione_blockchain WHERE contratto = ANY($1)',
    [contratti]
  );
  return rows[0].quanti === contratti.length ? rows[0].blocco : null;
}

export async function salva(contratti, chainId, blocco, client) {
  await client.query(
    `INSERT INTO sincronizzazione_blockchain (contratto, chain_id, ultimo_blocco)
     SELECT unnest($1::varchar[]), $2, $3
     ON CONFLICT (contratto) DO UPDATE SET ultimo_blocco = EXCLUDED.ultimo_blocco, chain_id = EXCLUDED.chain_id`,
    [contratti, chainId, blocco]
  );
}
