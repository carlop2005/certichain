// Avvisi via PEC. Un avviso non inviato si registra nel log ma non blocca mai l'operazione principale.
// REGOLA: nel testo mai dati degli studenti.
import { erroreSicuro, logger } from '../config/logger.js';
import { provider } from '../config/provider.js';
import { garantiAttivi } from '../db/repositories/utenteRepository.js';

export async function inviaPec(destinatario, oggetto, testo) {
  try {
    await provider.notificatore.invia({ destinatario, oggetto, testo });
  } catch (errore) {
    logger.error({ errore: erroreSicuro(errore) }, 'PEC non inviata');
  }
}

export async function avvisaGaranti(oggetto, testo) {
  try {
    for (const { emailIstituzionale } of await garantiAttivi()) await inviaPec(emailIstituzionale, oggetto, testo);
  } catch (errore) {
    logger.error({ errore: erroreSicuro(errore) }, 'Garanti non avvisati');
  }
}
