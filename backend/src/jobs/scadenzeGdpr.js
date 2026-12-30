// J7: avvisa chi deve rispondere a una richiesta GDPR aperta da più di 48 ore (limite: 72).
import { inRitardo } from '../db/repositories/gdprRepository.js';
import { avvisaGaranti, inviaPec } from '../utils/pec.js';
import { perOgnuno } from './perOgnuno.js';

const ORE_AVVISO = 48;
const giaAvvisate = new Set(); // un solo avviso per richiesta (si ripete solo se il Backend si riavvia)

export async function scadenzeGdpr() {
  const nuove = (await inRitardo(ORE_AVVISO)).filter(({ richiestaId }) => !giaAvvisate.has(richiestaId));
  await perOgnuno(nuove, async ({ richiestaId, dataRichiesta, statoAccreditamento, contattoIstituzionale }) => {
    const limite = new Date(dataRichiesta.getTime() + 72 * 60 * 60 * 1000).toISOString();
    const oggetto = 'CertiChain: richiesta GDPR in scadenza';
    const testo = `La richiesta di cancellazione ${richiestaId} attende una risposta. Termine: ${limite}.`;
    if (statoAccreditamento === 'REVOKED') await avvisaGaranti(oggetto, testo);
    else await inviaPec(contattoIstituzionale, oggetto, testo);
    giaAvvisate.add(richiestaId);
  });
}
