import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { CARTELLA_PROVA, URL_DATABASE_PROVA } from './test/databaseProva.js';

export default defineConfig({
  test: {
    // Database, porte e cartelle separati da quelli di sviluppo: i test non toccano i tuoi dati.
    env: {
      NODE_ENV: 'test',
      CHAIN_ID: '31337',
      CONFERME_BLOCCHI: '0',
      DATABASE_URL: URL_DATABASE_PROVA,
      FRONTEND_URL: 'http://localhost:5173',
      PUBLIC_VERIFY_URL: 'http://localhost:5173/verifica',
      KMS_URL: 'http://127.0.0.1:14200',
      IPFS_CLUSTER_URL: 'http://127.0.0.1:19094',
      IPFS_NODES: 'http://127.0.0.1:15999,http://127.0.0.1:15001', // il primo nodo è spento apposta
      SPID_PUBLIC_KEY_FILE: path.join(CARTELLA_PROVA, 'spid_public.pem'),
      PEC_OUTBOX_DIR: path.join(CARTELLA_PROVA, 'pec-outbox'),
    },
    globalSetup: './test/databaseProva.js',
    fileParallelism: false, // tutti i file condividono lo stesso database
  },
});
