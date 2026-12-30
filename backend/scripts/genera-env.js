// SOLO SVILUPPO: crea backend/.env per avviare il Backend fuori da Docker, con segreti casuali e chiavi SPID di prova.
// Non sovrascrive un .env esistente. Uso: node scripts/genera-env.js <password di PostgreSQL>
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { creaChiaviSpid } from './asserzione-prova.js';
import { walletHardhat } from './firma-prova.js';

const password = process.argv[2];
const cartella = path.resolve(import.meta.dirname, '..');
const destinazione = path.join(cartella, '.env');
if (!password || existsSync(destinazione)) {
  console.error(password ? 'backend/.env esiste già: cancellarlo per crearne uno nuovo.' : 'Uso: node scripts/genera-env.js <password di PostgreSQL>');
  process.exit(1);
}

const valori = {
  RPC_URL: 'http://localhost:8545',
  RELAYER_PRIVATE_KEY: walletHardhat(1).privateKey,
  KMS_URL: 'http://localhost:4200',
  IPFS_CLUSTER_URL: 'http://localhost:9094',
  IPFS_NODES: 'http://localhost:5001',
  SPID_PUBLIC_KEY_FILE: '.prova/spid_public.pem',
  PEC_OUTBOX_DIR: '.prova/pec-outbox',
};
for (const nome of ['PGCRYPTO_KEY', 'CF_HMAC_KEY', 'JWT_SECRET', 'KMS_API_TOKEN']) valori[nome] = randomBytes(32).toString('hex');

const contenuto = readFileSync(path.join(cartella, '.env.example'), 'utf8')
  .replace(/^([A-Z_]+)=(.*)$/gm, (riga, nome) => (nome in valori ? `${nome}=${valori[nome]}` : riga))
  .replace(':PASSWORD@', () => `:${encodeURIComponent(password)}@`);
creaChiaviSpid(path.join(cartella, '.prova'));
writeFileSync(destinazione, contenuto);
console.log('Creati backend/.env e le chiavi SPID di prova in backend/.prova');
