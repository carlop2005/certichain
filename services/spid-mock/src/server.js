// Avvio dello SPID simulato. Variabile: FRONTEND_URL (§6.7). La chiave privata è montata come segreto.
import { readFileSync } from 'node:fs';
import { creaApp } from './app.js';

const PORTA = 4100;
const chiavePrivata = readFileSync(process.env.SPID_PRIVATE_KEY_FILE ?? '/run/secrets/spid_private.pem');
const utenti = JSON.parse(readFileSync(new URL('../utenti.json', import.meta.url), 'utf8'));
const urlFrontend = process.env.FRONTEND_URL ?? 'http://localhost:5173';

const server = creaApp({ utenti, chiavePrivata, urlFrontend }).listen(PORTA, () =>
  console.log(`SPID SIMULATO in ascolto su http://localhost:${PORTA}`)
);
for (const segnale of ['SIGINT', 'SIGTERM']) process.once(segnale, () => server.close(() => process.exit(0)));
