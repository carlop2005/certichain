// UC-06: diritto all'oblio e Crypto-Shredding.
import { logger } from '../config/logger.js';
import { inTransazione } from '../db/pool.js';
import * as audit from '../db/repositories/auditRepository.js';
import * as certificati from '../db/repositories/certificatoRepository.js';
import * as gdpr from '../db/repositories/gdprRepository.js';
import * as proposte from '../db/repositories/propostaRepository.js';
import * as rimozioni from '../db/repositories/rimozioneRepository.js';
import * as titolari from '../db/repositories/titolareRepository.js';
import { ErroreApi, nonTrovato } from '../utils/errori.js';
import { consumaAsserzione, verificaAsserzione } from '../utils/spid.js';
import { creaCancellazione } from './governanceService.js';
import { completaSePossibile } from './recoveryService.js';

const ORE_LIMITE = 72; // RNF-14, da data_richiesta (D-24)
const statoNonValido = () => new ErroreApi(409, 'STATO_NON_VALIDO', 'La richiesta non è nello stato giusto per questa operazione.');

/** @param {{ asserzioneSpid: string, ambito: { tipo: 'TUTTI' } | { tipo: 'ATENEI', enteIds: string[] } }} dati */
export async function apri(studente, { asserzioneSpid, ambito }) {
  const { codiceFiscale, jti } = await verificaAsserzione(asserzioneSpid);

  return inTransazione(async (client) => {
    await titolari.blocca(studente.id, client);
    if ((await titolari.trovaPerCodiceFiscale(codiceFiscale, client))?.id !== studente.id) {
      throw new ErroreApi(403, 'PROFILO_NON_CORRISPONDENTE', "L'identità SPID/CIE non è quella di questo profilo.");
    }

    const tutti = await certificati.riepilogoTitolare(studente.id, client);
    const enteIds = ambito.tipo === 'TUTTI' ? [...new Set(tutti.map((c) => c.enteId))] : [...new Set(ambito.enteIds)];
    const nellAmbito = tutti.filter((c) => enteIds.includes(c.enteId));
    if (nellAmbito.some((c) => c.stato === 'PRELIMINARE')) {
      throw new ErroreApi(409, 'EMISSIONE_IN_CORSO', "È in corso l'emissione di un certificato: riprova tra qualche minuto.");
    }
    const perEnte = Map.groupBy(nellAmbito, (c) => c.enteId);
    if (enteIds.length === 0 || enteIds.some((id) => !perEnte.has(id))) {
      throw new ErroreApi(409, 'NESSUN_CERTIFICATO', 'Non risultano certificati da cancellare per gli atenei indicati.');
    }
    for (const enteId of enteIds) {
      if (await gdpr.esisteAttiva(studente.id, enteId, client)) {
        throw new ErroreApi(409, 'RICHIESTA_GIA_ATTIVA', 'Hai già una richiesta di cancellazione in corso per uno di questi atenei.');
      }
    }

    await consumaAsserzione(jti, client);
    const ambitoCancellazione =
      ambito.tipo === 'TUTTI' ? 'TUTTI' : [...new Set(nellAmbito.map((c) => c.codiceAteneo))].join(',');
    const richieste = [];
    for (const [enteId, suoi] of perEnte) {
      const dati = { titolareId: studente.id, enteId, ambitoCancellazione, certificateIds: suoi.map((c) => c.certificateId) };
      const { richiestaId, stato } = await gdpr.inserisci(dati, client);
      if (suoi[0].statoAccreditamento === 'REVOKED') await creaCancellazione({ richiestaId, enteId }, client);
      richieste.push({ richiestaId, enteId, stato });
    }
    return { richieste };
  });
}

const filtro = ({ ruolo, id }) => ({ TITOLARE: { titolareId: id }, ISSUER: { enteId: id }, GARANTE: {} })[ruolo];

export async function elenca(utente) {
  return (await gdpr.elenca(filtro(utente))).map(vista);
}

export async function dettaglio(utente, richiestaId) {
  const [richiesta] = await gdpr.elenca({ ...filtro(utente), richiestaId });
  if (!richiesta) throw nonTrovato();
  return vista(richiesta);
}

/** Lo stato resta PENDING fino alla conferma on-chain. */
export async function approva(ente, richiestaId, operatoreId) {
  return inTransazione(async (client) => {
    const richiesta = await delMioAteneo(ente, richiestaId, client);
    if (richiesta.stato !== 'PENDING') throw statoNonValido();
    const certificateIds = await gdpr.daCancellare(richiestaId, client);
    if (!richiesta.approvataIl) {
      await gdpr.approva(richiestaId, client);
      await registraAudit(certificateIds, ente, operatoreId, 'APPROVA_GDPR', client);
    }
    return { richiestaId, stato: 'PENDING', certificateIds };
  });
}

export async function rifiuta(ente, richiestaId, { motivazione, operatoreId }) {
  if (!motivazione) throw new ErroreApi(400, 'MOTIVAZIONE_OBBLIGATORIA', 'Per rifiutare serve una motivazione.');
  return inTransazione(async (client) => {
    const richiesta = await delMioAteneo(ente, richiestaId, client);
    // Dopo l'approvazione la transazione di burn potrebbe essere già partita: non si può più rifiutare.
    if (richiesta.stato !== 'PENDING' || richiesta.approvataIl) throw statoNonValido();
    await registraAudit(await gdpr.daCancellare(richiestaId, client), ente, operatoreId, 'RIFIUTA_GDPR', client);
    await gdpr.rifiuta(richiestaId, motivazione, client);
    return { richiestaId, stato: 'REJECTED' };
  });
}

export async function registraTx(ente, richiestaId, txHash) {
  return inTransazione(async (client) => {
    const richiesta = await delMioAteneo(ente, richiestaId, client);
    if (!richiesta.approvataIl) {
      throw new ErroreApi(409, 'PRATICA_NON_APPROVATA', 'Prima di cancellare bisogna approvare la richiesta.');
    }
    if (richiesta.stato === 'PENDING') await gdpr.salvaTx(richiestaId, txHash, client);
    return { richiestaId, stato: richiesta.stato };
  });
}

export async function registraFallimento(ente, richiestaId) {
  return inTransazione(async (client) => {
    const richiesta = await delMioAteneo(ente, richiestaId, client);
    if (richiesta.stato !== 'PENDING') throw statoNonValido();
    await gdpr.salvaTx(richiestaId, null, client);
    return { richiestaId, stato: 'PENDING' };
  });
}

/**
 * Crypto-Shredding, solo dopo SBTBurned (§5.8). Vale per ogni burn, anche senza una richiesta. Idempotente.
 * Chiave KMS e file IPFS vengono distrutti subito dopo il COMMIT, da rimozioneService.
 */
export async function cancellaCertificato({ certificateId, txHash, operatoreWallet }, client) {
  const certificato = await certificati.trovaEBlocca(certificateId, client);
  if (!certificato) {
    logger.error({ certificateId, grave: true }, 'Burn on-chain di un certificato sconosciuto');
    return;
  }
  if (certificato.stato === 'BURNED_GDPR') return;

  const richiestaId = await gdpr.idPerCertificato(certificateId, client);
  await rimozioni.inserisciDaCertificato(certificateId, richiestaId, client);
  await certificati.cancellaDati(certificateId, client);
  await proposte.respingiRiemissioni(certificateId, client);
  await audit.registra({ certificateId, operatoreWallet, azione: 'CANCELLAZIONE_CONFERMATA' }, client);
  if (richiestaId) {
    await gdpr.salvaTx(richiestaId, txHash, client);
    await gdpr.completaSeFinita(richiestaId, client);
  }
  // Si elimina l'account qui, perché dopo il COMMIT il legame certificato → studente non esiste più.
  if (!(await titolari.eliminaSeSenzaCertificati(certificato.titolareId, client))) {
    await completaSePossibile(certificato.titolareId, client);
  }
}

async function delMioAteneo(ente, richiestaId, client) {
  const richiesta = await gdpr.trovaEBlocca(richiestaId, client);
  if (richiesta?.enteId !== ente.id) throw nonTrovato();
  return richiesta;
}

async function registraAudit(certificateIds, ente, operatoreId, azione, client) {
  for (const certificateId of certificateIds) {
    await audit.registra({ certificateId, operatoreWallet: ente.walletAddress, operatoreId, azione }, client);
  }
}

function vista(g) {
  return {
    richiestaId: g.richiestaId,
    stato: g.stato,
    ambitoCancellazione: g.ambitoCancellazione,
    approvata: g.approvataIl !== null,
    ente: { id: g.enteId, denominazioneUfficiale: g.denominazioneUfficiale },
    titolare: g.titolareId && { id: g.titolareId, nome: g.nome, cognome: g.cognome },
    certificati: g.certificati,
    motivazioneRifiuto: g.motivazioneRifiuto,
    dataRichiesta: g.dataRichiesta,
    dataLimite: new Date(g.dataRichiesta.getTime() + ORE_LIMITE * 60 * 60 * 1000),
    dataEvasione: g.dataEvasione,
  };
}
