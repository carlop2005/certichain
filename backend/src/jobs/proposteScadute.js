// J4: chiude le votazioni scadute ed elimina le proposte respinte da più di 30 giorni.
import { inTransazione } from '../db/pool.js';
import { eliminaSenzaProposte } from '../db/repositories/enteRepository.js';
import * as proposte from '../db/repositories/propostaRepository.js';
import { avvisaRespinta } from '../services/governanceService.js';
import { perOgnuno } from './perOgnuno.js';

export async function proposteScadute() {
  await perOgnuno(await proposte.scadute(), async (propostaId) => {
    const scaduta = await inTransazione(async (client) => {
      const proposta = await proposte.trovaEBlocca(propostaId, { client });
      if (proposta?.stato !== 'PENDING') return null; // votata proprio adesso
      await proposte.respingi(propostaId, client);
      return proposta;
    });
    if (scaduta) await avvisaRespinta(scaduta);
  });
  await inTransazione(async (client) => {
    await proposte.eliminaRespinteVecchie(client);
    await eliminaSenzaProposte(client);
  });
}
