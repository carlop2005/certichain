// Pianificazione dei job periodici (§5.10).
import cron from 'node-cron';
import { erroreSicuro, logger } from '../config/logger.js';
import { inviaTutte } from '../services/relayerService.js';
import { eseguiRimozioni } from '../services/rimozioneService.js';
import { ErroreRete } from '../utils/errori.js';
import { emissioniScadute } from './emissioniScadute.js';
import { leggiEventi } from './lettoreEventi.js';
import { proposteScadute } from './proposteScadute.js';
import { pulizia } from './pulizia.js';
import { revocheScadute } from './revocheScadute.js';
import { scadenzeGdpr } from './scadenzeGdpr.js';

const PIANO = [
  ['J1 lettore eventi', '*/5 * * * * *', leggiEventi],
  ['J2 emissioni scadute', '*/5 * * * *', emissioniScadute],
  ['J3 revoche scadute', '*/5 * * * *', revocheScadute],
  ['J4 proposte scadute', '0 * * * *', proposteScadute],
  ['J5 relayer', '*/30 * * * * *', inviaTutte],
  ['J6 rimozioni', '* * * * *', eseguiRimozioni],
  ['J7 scadenze GDPR', '0 * * * *', scadenzeGdpr],
  ['J8 pulizia', '0 * * * *', pulizia],
];

/**
 * Avvia tutti i job. Un job lento salta il giro successivo invece di sovrapporsi a sé stesso.
 * @param {(errore: ErroreRete) => void} suErroreFatale la blockchain non corrisponde più al database
 * @returns {() => Promise<void>} funzione che ferma i job e aspetta quelli in esecuzione
 */
export function avviaJob(suErroreFatale) {
  const inEsecuzione = new Map();
  const attivita = PIANO.map(([nome, orario, funzione]) =>
    cron.schedule(orario, () => {
      if (inEsecuzione.has(nome)) return;
      const giro = funzione()
        .catch((errore) => {
          if (errore instanceof ErroreRete) suErroreFatale(errore);
          else logger.error({ job: nome, errore: erroreSicuro(errore) }, 'Job non riuscito: si riprova al prossimo giro');
        })
        .finally(() => inEsecuzione.delete(nome));
      inEsecuzione.set(nome, giro);
    })
  );
  return async () => {
    await Promise.all(attivita.map((singola) => singola.stop()));
    await Promise.all(inEsecuzione.values());
  };
}
