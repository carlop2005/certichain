// J1: legge gli eventi dei due contratti e aggiorna il database (§5.9). La blockchain ha l'ultima parola.
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { provider } from '../config/provider.js';
import { inTransazione } from '../db/pool.js';
import * as certificati from '../db/repositories/certificatoRepository.js';
import * as enti from '../db/repositories/enteRepository.js';
import * as proposte from '../db/repositories/propostaRepository.js';
import * as sincronizzazione from '../db/repositories/sincronizzazioneRepository.js';
import { annullaOperazioniEnte, finalizzaEmissione, finalizzaRevoca } from '../services/certificatoService.js';
import { cancellaCertificato } from '../services/gdprService.js';
import { prendiInCaricoEnte } from '../services/governanceService.js';
import { finalizzaRiemissione } from '../services/recoveryService.js';
import { avviaRimozioni } from '../services/rimozioneService.js';
import { ErroreRete } from '../utils/errori.js';
import { inviaPec } from '../utils/pec.js';

const BLOCCHI_PER_PACCHETTO = 1000;

export async function leggiEventi() {
  const { blockchain } = provider;
  const contratti = Object.values(blockchain.indirizzi);
  const attuale = (await blockchain.ultimoBlocco()).numero;
  let ultimo = (await sincronizzazione.ultimoBlocco(contratti)) ?? blockchain.bloccoDeploy - 1;
  if (ultimo > attuale) {
    throw new ErroreRete(
      `Il database è fermo al blocco ${ultimo} ma la blockchain è al blocco ${attuale}: la rete locale è stata azzerata. ` +
        'Ripartire con un database vuoto (§2.1).'
    );
  }

  const fine = attuale - env.CONFERME_BLOCCHI;
  while (ultimo < fine) {
    const a = Math.min(ultimo + BLOCCHI_PER_PACCHETTO, fine);
    const eventi = await blockchain.leggiEventi(ultimo + 1, a);
    const dopoIlCommit = [];
    // Effetti e cursore nella stessa transazione: se qualcosa fallisce, il pacchetto si rilegge da capo.
    await inTransazione(async (client) => {
      for (const evento of eventi) {
        const seguito = await GESTORI[evento.nome](evento.dati, evento.txHash, client);
        if (seguito) dopoIlCommit.push(seguito);
      }
      await sincronizzazione.salva(contratti, env.CHAIN_ID, a, client);
    });
    if (eventi.length > 0) logger.info({ eventi: eventi.map((e) => e.nome), finoAlBlocco: a }, 'Eventi elaborati');
    for (const seguito of dopoIlCommit) await seguito();
    ultimo = a;
  }
}

/**
 * Un gestore per evento, tutti idempotenti. Può restituire una funzione da eseguire dopo il COMMIT:
 * PEC e distruzioni in KMS/IPFS non devono avvenire se la transazione SQL viene annullata.
 */
const GESTORI = {
  async PropostaEseguita({ propostaId }, txHash, client) {
    const trovata = await proposte.segnaEseguita(propostaId, txHash, client);
    if (!trovata) logger.warn({ propostaId }, 'Proposta eseguita on-chain già registrata o non presente nel database');
  },

  async IssuerAccredited({ ente: walletAddress }, txHash, client) {
    const ente = await enti.trovaPerWallet(walletAddress, client);
    if (!ente) return void logger.error({ walletAddress, grave: true }, 'Accreditato on-chain un ateneo sconosciuto');
    if (!(await enti.accredita(ente.id, client))) return undefined;
    return () =>
      inviaPec(ente.contattoIstituzionale, 'CertiChain: accreditamento completato',
        `"${ente.denominazioneUfficiale}" è ora accreditata e può emettere certificati.`);
  },

  async IssuerRevoked({ ente: walletAddress, dataCompromissione }, txHash, client) {
    const ente = await enti.trovaPerWallet(walletAddress, client);
    if (!ente) return void logger.error({ walletAddress, grave: true }, 'Revocato on-chain un ateneo sconosciuto');
    if (!(await enti.revoca(ente.id, dataCompromissione ? new Date(dataCompromissione * 1000) : null, client))) return undefined;
    await annullaOperazioniEnte(ente.id, client);
    await prendiInCaricoEnte(ente.id, client);
    return async () => {
      avviaRimozioni();
      await inviaPec(ente.contattoIstituzionale, 'CertiChain: accreditamento revocato',
        `L'accreditamento di "${ente.denominazioneUfficiale}" è stato revocato dal Consorzio.`);
    };
  },

  async CertificateIssued(dati, txHash, client) {
    await finalizzaEmissione({ ...dati, txHash }, client);
  },

  async CertificateRevoked({ certificateId }, txHash, client) {
    await finalizzaRevoca({ certificateId, txHash }, client);
  },

  async SBTReissued(dati, txHash, client) {
    await finalizzaRiemissione({ ...dati, txHash, operatoreWallet: await chiHaAgito(dati.certificateId, client) }, client);
  },

  async SBTBurned({ certificateId }, txHash, client) {
    await cancellaCertificato({ certificateId, txHash, operatoreWallet: await chiHaAgito(certificateId, client) }, client);
    return avviaRimozioni;
  },
};

/** Riemissione e burn li fa l'emittente o, se è REVOKED, solo il Multi-Sig (§4.3). */
async function chiHaAgito(certificateId, client) {
  const certificato = await certificati.trova(certificateId, client);
  return certificato?.statoAccreditamento === 'REVOKED' ? provider.blockchain.indirizzi.MultiSigGovernance : certificato?.walletEnte;
}
