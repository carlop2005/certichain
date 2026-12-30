// Distruzione di chiavi KMS e file IPFS (J6). Ogni passo è registrato: se si interrompe, riprende da dov'era.
import { erroreSicuro, logger } from '../config/logger.js';
import { provider } from '../config/provider.js';
import { inTransazione } from '../db/pool.js';
import * as gdpr from '../db/repositories/gdprRepository.js';
import * as rimozioni from '../db/repositories/rimozioneRepository.js';

let inCorso = null;

/** Completa le righe di rimozione_pendente. Chiamate contemporanee aspettano lo stesso giro. */
export function eseguiRimozioni() {
  inCorso ??= giro().finally(() => {
    inCorso = null;
  });
  return inCorso;
}

/** Come eseguiRimozioni, ma senza far aspettare chi chiama. In caso di errore ci riprova il job J6. */
export function avviaRimozioni() {
  eseguiRimozioni().catch((errore) => logger.error({ errore: erroreSicuro(errore) }, 'Rimozioni interrotte'));
}

async function giro() {
  for (const { id, keyIdKMS, cidIPFS, richiestaGdprId, kmsFatto, ipfsFatto } of await rimozioni.elenca()) {
    try {
      if (!kmsFatto) {
        if (keyIdKMS) await provider.kms.distruggiChiaveAES(keyIdKMS);
        await rimozioni.segnaKmsFatto(id);
      }
      if (!ipfsFatto) {
        if (cidIPFS) await provider.ipfs.rimuoviPinFile(cidIPFS);
        await rimozioni.segnaIpfsFatto(id);
      }
      await inTransazione(async (client) => {
        await rimozioni.elimina(id, client);
        if (richiestaGdprId) await gdpr.completaSeFinita(richiestaGdprId, client);
      });
    } catch (errore) {
      logger.warn({ rimozioneId: id, errore: erroreSicuro(errore) }, 'Rimozione da ritentare');
      await rimozioni.segnaFallita(id);
    }
  }
}
