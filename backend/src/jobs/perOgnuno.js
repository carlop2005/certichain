import { erroreSicuro, logger } from '../config/logger.js';

/** Esegue "azione" su ogni id: un errore su uno non impedisce di elaborare gli altri. */
export async function perOgnuno(ids, azione) {
  for (const id of ids) {
    try {
      await azione(id);
    } catch (errore) {
      logger.error({ id, errore: erroreSicuro(errore) }, 'Elemento da rielaborare al prossimo ciclo');
    }
  }
}
