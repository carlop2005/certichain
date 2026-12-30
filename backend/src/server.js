// Avvio del Backend: controlli iniziali, HTTP, job periodici e lettore degli eventi.
import { creaApp } from './app.js';
import { env } from './config/env.js';
import { erroreSicuro, logger } from './config/logger.js';
import { provider } from './config/provider.js';
import { chiudiPool, verificaDatabase } from './db/pool.js';
import { garantiAttivi } from './db/repositories/utenteRepository.js';
import { avviaJob } from './jobs/index.js';
import { leggiEventi } from './jobs/lettoreEventi.js';
import { ErroreRete } from './utils/errori.js';

function interrompi(errore, messaggio) {
  logger.fatal({ errore: erroreSicuro(errore) }, messaggio);
  process.exit(1);
}

try {
  await verificaDatabase();
} catch (errore) {
  interrompi(errore, 'Avvio interrotto: database non pronto');
}
try {
  await provider.blockchain.verificaRete();
  await controllaGaranti();
  await leggiEventi(); // recupera gli eventi persi mentre il Backend era spento
} catch (errore) {
  if (errore instanceof ErroreRete) interrompi(errore, 'Avvio interrotto: blockchain sbagliata o azzerata');
  // Nodo irraggiungibile o errore temporaneo: il Backend parte lo stesso e i job riprovano da soli.
  logger.error({ errore: erroreSicuro(errore) }, 'Blockchain non pronta: i job riproveranno');
}

const server = creaApp().listen(env.PORT, (errore) => {
  if (errore) interrompi(errore, 'Avvio interrotto: porta non disponibile');
  logger.info(`Backend in ascolto su http://localhost:${env.PORT}/api`);
});
const fermaJob = avviaJob((errore) => interrompi(errore, 'Backend fermato: blockchain sbagliata o azzerata'));

// Spegnimento ordinato (Ctrl+C o "docker stop"): prima richieste e job in corso, poi il database.
for (const segnale of ['SIGINT', 'SIGTERM']) {
  process.once(segnale, async () => {
    await Promise.all([new Promise((fine) => server.close(fine)), fermaJob()]);
    await chiudiPool();
    process.exit(0);
  });
}

/** Un Garante presente solo nel database voterebbe con una firma che il contratto rifiuta. */
async function controllaGaranti() {
  const { garanti } = await provider.blockchain.configurazione();
  const estranei = (await garantiAttivi()).filter(({ walletAddress }) => !garanti.includes(walletAddress));
  if (estranei.length > 0) {
    logger.warn({ wallet: estranei.map((g) => g.walletAddress) }, 'Garanti del database non registrati nel contratto');
  }
}
