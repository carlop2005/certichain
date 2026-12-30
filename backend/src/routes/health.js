// GET /api/health: 200 se tutti i servizi rispondono, altrimenti 503 con l'elenco di quelli che mancano.
import { Router } from 'express';
import { env } from '../config/env.js';
import { provider } from '../config/provider.js';
import { query } from '../db/pool.js';
import { ErroreApi } from '../utils/errori.js';

export const rotteHealth = Router();

// Qualunque risposta HTTP, anche un errore, dimostra che il servizio è acceso.
const risponde = (url, opzioni) => fetch(url, { ...opzioni, signal: AbortSignal.timeout(3000) });

const CONTROLLI = {
  database: () => query('SELECT 1'),
  blockchain: () => provider.blockchain.ultimoBlocco(),
  kms: () => risponde(env.KMS_URL),
  cluster: () => risponde(`${env.IPFS_CLUSTER_URL}/id`),
  // Il download riprova sull'altro nodo: basta che ne risponda uno.
  ipfs: () => Promise.any(env.IPFS_NODES.map((nodo) => risponde(`${nodo}/api/v0/id`, { method: 'POST' }))),
};

rotteHealth.get('/', async (req, res) => {
  const esiti = await Promise.allSettled(Object.values(CONTROLLI).map((controllo) => controllo()));
  const spenti = Object.keys(CONTROLLI).filter((_, i) => esiti[i].status === 'rejected');
  if (spenti.length > 0) {
    throw new ErroreApi(503, 'SERVIZIO_NON_DISPONIBILE', 'Alcuni servizi non rispondono.',
      spenti.map((campo) => ({ campo, problema: 'non raggiungibile' })));
  }
  res.json({ stato: 'OK' });
});
