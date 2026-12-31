// Avvio del KMS locale. Variabili: KMS_API_TOKEN, KMS_MASTER_KEY (§6.7).
import { accessSync, constants, mkdirSync } from 'node:fs';
import { creaApp } from './app.js';
import { creaArchivio } from './archivio.js';

const { KMS_API_TOKEN: token, KMS_MASTER_KEY: principale } = process.env;
const CARTELLA = process.env.KMS_DATA_DIR ?? '/data/kms';
const PORTA = 4200;

if (!token || !/^[0-9a-f]{64}$/.test(principale ?? '')) {
  console.error('KMS non avviato: servono KMS_API_TOKEN e KMS_MASTER_KEY (64 caratteri esadecimali).');
  process.exit(1);
}
mkdirSync(CARTELLA, { recursive: true });
try {
  accessSync(CARTELLA, constants.W_OK);
} catch {
  // Meglio fermarsi subito che scoprirlo alla prima emissione.
  console.error(`KMS non avviato: non può scrivere nella cartella ${CARTELLA}.`);
  process.exit(1);
}

const archivio = creaArchivio({ cartella: CARTELLA, chiavePrincipale: Buffer.from(principale, 'hex') });
const server = creaApp({ archivio, token }).listen(PORTA, () => console.log(`KMS in ascolto sulla porta ${PORTA}`));

for (const segnale of ['SIGINT', 'SIGTERM']) process.once(segnale, () => server.close(() => process.exit(0)));
