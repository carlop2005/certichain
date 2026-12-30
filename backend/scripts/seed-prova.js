// SOLO SVILUPPO: inserisce i tre Garanti di prova di §2.2. Atenei e studenti si creano con le API (UC-01, UC-11).
// Sostituisce database/002_seed_garanti.sql finché non c'è. Si può rieseguire: non crea doppioni.
import { env } from '../src/config/env.js';
import { chiudiPool, inTransazione } from '../src/db/pool.js';
import { walletHardhat } from './firma-prova.js';

if (env.CHAIN_ID !== 31337) throw new Error('Il seed di prova funziona solo sulla rete locale (CHAIN_ID=31337).');

await inTransazione(async (client) => {
  for (const numero of [2, 3, 4]) {
    const { rows } = await client.query(
      "INSERT INTO utente (wallet_address, ruolo) VALUES ($1, 'GARANTE') ON CONFLICT DO NOTHING RETURNING id",
      [walletHardhat(numero).address.toLowerCase()]
    );
    if (rows.length === 0) continue;
    await client.query('INSERT INTO membro_garante (id, ente_appartenenza, email_istituzionale) VALUES ($1, $2, $3)', [
      rows[0].id,
      `Garante di prova ${numero - 1}`,
      `garante${numero - 1}@esempio.it`,
    ]);
  }
});
await chiudiPool();
console.log('Garanti di prova pronti (account Hardhat 2, 3 e 4).');
