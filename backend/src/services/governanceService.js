// UC-01, UC-02 e azioni del Consorzio al posto di un ateneo REVOKED (rami di UC-05 e UC-06).
import { provider } from '../config/provider.js';
import { inTransazione } from '../db/pool.js';
import * as enti from '../db/repositories/enteRepository.js';
import * as gdpr from '../db/repositories/gdprRepository.js';
import * as proposte from '../db/repositories/propostaRepository.js';
import * as recovery from '../db/repositories/recoveryRepository.js';
import * as utenti from '../db/repositories/utenteRepository.js';
import { verificaFirmaGovernance } from '../utils/eip712.js';
import { ErroreApi, nonTrovato } from '../utils/errori.js';
import { idCasuale } from '../utils/formati.js';
import { possessoVerificato } from '../utils/messaggi.js';
import { inviaPec } from '../utils/pec.js';
import { avviaInvio } from './relayerService.js';

const GIORNO_S = 24 * 60 * 60;
const GIORNI_VOTAZIONE = 30;
const GIORNI_FIRMA = 45;
const TOLLERANZA_SCADENZA_S = 10 * 60;
const MAX_BATCH_GDPR = 50; // limite del contratto (§4.2)

export const TIPI_CONSORZIO = ['RIEMISSIONE_SBT', 'CANCELLAZIONE_GDPR'];

const adessoS = () => Math.floor(Date.now() / 1000);
const firmaNonValida = () => new ErroreApi(400, 'FIRMA_NON_VALIDA', 'La firma non è valida o non corrisponde al wallet.');
const propostaGiaAttiva = () => new ErroreApi(409, 'PROPOSTA_GIA_ATTIVA', 'Esiste già una proposta in corso.');
const enteGiaAccreditato = () => new ErroreApi(409, 'ENTE_GIA_ACCREDITATO', "L'ateneo è già accreditato.");

/** Dati comuni delle proposte create dal Backend: voto entro 30 giorni, firma valida 45 (D-06). */
async function nuovaProposta(dati) {
  const { sogliaQuorum } = await provider.blockchain.configurazione();
  const adesso = adessoS();
  return {
    propostaId: idCasuale(),
    sogliaQuorum,
    dataScadenza: new Date((adesso + GIORNI_VOTAZIONE * GIORNO_S) * 1000),
    scadenzaFirma: adesso + GIORNI_FIRMA * GIORNO_S,
    ...dati,
  };
}

// ---- UC-01: richiesta di accreditamento ----

export async function richiediAccreditamento(dati) {
  const { walletAddress, denominazioneUfficiale, codiceAteneo, contattoIstituzionale, emessoIl, firmaPossesso } = dati;
  const prova = { operazione: 'ACCREDITAMENTO', walletAddress, riferimento: codiceAteneo, emessoIl, firma: firmaPossesso };
  if (!possessoVerificato(prova)) throw firmaNonValida();
  const proposta = await nuovaProposta({ tipoAzione: 'ACCREDITAMENTO' });

  return inTransazione(async (client) => {
    await utenti.bloccaWallet(walletAddress, client);
    await enti.bloccaCodice(codiceAteneo, client);

    let ente = await enti.trovaPerWallet(walletAddress, client);
    if (ente?.statoAccreditamento === 'REVOKED') {
      throw new ErroreApi(409, 'WALLET_REVOCATO', 'Questo wallet è stato revocato: serve un wallet istituzionale nuovo.');
    }
    if (ente?.statoAccreditamento === 'ISSUER') throw enteGiaAccreditato();
    if (!ente && (await utenti.walletInUso(walletAddress, client))) {
      throw new ErroreApi(409, 'WALLET_GIA_IN_USO', "L'indirizzo è già associato a un altro profilo.", [
        { campo: 'walletAddress', problema: 'già in uso' },
      ]);
    }
    if (ente && (await proposte.esisteAttiva(ente.id, 'ACCREDITAMENTO', client))) throw propostaGiaAttiva();
    // Due accreditamenti in corso per lo stesso codice finirebbero entrambi on-chain: il secondo si ferma qui.
    const codice = await enti.situazioneCodice(codiceAteneo, client);
    if (codice.accreditato) throw enteGiaAccreditato();
    if (codice.conPropostaAttiva) throw propostaGiaAttiva();

    if (ente) {
      await enti.aggiornaRichiesta({ id: ente.id, denominazioneUfficiale, codiceAteneo, contattoIstituzionale }, client);
    } else {
      ente = { id: await utenti.inserisci({ walletAddress, ruolo: 'ISSUER', attivo: false }, client) };
      await enti.inserisci({ id: ente.id, denominazioneUfficiale, codiceAteneo, contattoIstituzionale }, client);
    }
    const { dataCreazione, dataScadenza } = await proposte.inserisci({ ...proposta, enteId: ente.id }, client);
    return { propostaId: proposta.propostaId, stato: 'PENDING', dataCreazione, dataScadenza };
  });
}

// ---- UC-02: proposta di revoca ----

export async function proponiRevoca(garante, dati) {
  const { propostaId, enteId, motivazione, dataCompromissione, scadenzaFirma, firmaEIP712 } = dati;
  if (Math.abs(scadenzaFirma - (adessoS() + GIORNI_FIRMA * GIORNO_S)) > TOLLERANZA_SCADENZA_S) {
    throw new ErroreApi(400, 'SCADENZA_NON_VALIDA', 'La scadenza della firma deve essere tra 45 giorni.');
  }
  const { sogliaQuorum } = await provider.blockchain.configurazione();

  const esito = await inTransazione(async (client) => {
    const ente = await enti.trovaPerId(enteId, client);
    if (!ente) throw nonTrovato();
    if (ente.statoAccreditamento !== 'ISSUER') {
      throw new ErroreApi(409, 'ENTE_NON_ACCREDITATO', "L'ateneo non è attualmente accreditato.");
    }
    await enti.bloccaCodice(ente.codiceAteneo, client);
    if ((await proposte.esisteAttiva(enteId, 'REVOCA_ENTE', client)) || (await proposte.esisteId(propostaId, client))) {
      throw propostaGiaAttiva();
    }
    await proposte.inserisci(
      {
        propostaId,
        tipoAzione: 'REVOCA_ENTE',
        enteId,
        garantePromotoreId: garante.id,
        motivazione,
        dataCompromissione,
        sogliaQuorum,
        dataScadenza: new Date((scadenzaFirma - (GIORNI_FIRMA - GIORNI_VOTAZIONE) * GIORNO_S) * 1000),
        scadenzaFirma,
      },
      client
    );
    // Il promotore ha già firmato: il suo è il primo voto favorevole.
    return registraVoto({ propostaId, tipi: ['REVOCA_ENTE'], garante, voto: 'APPROVE', firmaEIP712 }, client);
  });
  if (esito.stato === 'APPROVED') avviaInvio(propostaId);
  return {
    propostaId,
    stato: esito.stato,
    votiFavorevoli: esito.votiFavorevoli,
    sogliaQuorum,
    dataScadenza: esito.dataScadenza,
  };
}

// ---- Lettura, voto ed esecuzione: uguali per tutte le proposte ----

export async function elenca(tipi, stato, garante) {
  const { garanti } = await provider.blockchain.configurazione();
  return (await proposte.elenca({ tipi, stato, garanteId: garante.id })).map((p) => vista(p, garanti.length));
}

export async function dettaglio(tipi, propostaId, garante) {
  const { garanti } = await provider.blockchain.configurazione();
  const proposta = await proposte.trova(propostaId, { tipi, garanteId: garante.id });
  if (!proposta) throw nonTrovato();
  return vista(proposta, garanti.length);
}

/** @param {{ propostaId: string, tipi: string[], garante: object, voto: 'APPROVE' | 'REJECT', firmaEIP712: string, motivazione?: string }} dati */
export async function vota(dati) {
  const proposta = await inTransazione((client) => registraVoto(dati, client));
  if (proposta.stato === 'APPROVED') avviaInvio(proposta.propostaId);
  if (proposta.stato === 'REJECTED') await avvisaRespinta(proposta);
  const { propostaId, stato, votiFavorevoli, votiContrari, sogliaQuorum } = proposta;
  return { propostaId, stato, votiFavorevoli, votiContrari, sogliaQuorum };
}

async function registraVoto({ propostaId, tipi, garante, voto, firmaEIP712, motivazione }, client) {
  const { garanti } = await provider.blockchain.configurazione();
  const opzioni = { tipi, garanteId: garante.id, client };
  const proposta = await proposte.trovaEBlocca(propostaId, opzioni);
  if (!proposta) throw nonTrovato();
  if (proposta.stato !== 'PENDING' || proposta.dataScadenza <= new Date()) {
    throw new ErroreApi(409, 'PROPOSTA_NON_VOTABILE', 'La votazione su questa proposta è chiusa.');
  }
  if (proposta.votoGarante !== null) throw new ErroreApi(409, 'VOTO_GIA_ESPRESSO', 'Hai già votato questa proposta.');

  const favorevole = voto === 'APPROVE';
  if (!favorevole && proposta.tipoAzione === 'CANCELLAZIONE_GDPR' && !motivazione) {
    throw new ErroreApi(400, 'MOTIVAZIONE_OBBLIGATORIA', 'Per respingere una cancellazione GDPR serve una motivazione.');
  }
  const firma = verificaFirmaGovernance(proposta, favorevole, firmaEIP712, garante.walletAddress);
  if (!firma) throw firmaNonValida();
  await proposte.inserisciFirma({ propostaId, garanteId: garante.id, firma, favorevole, motivazione }, client);

  const favorevoli = proposta.votiFavorevoli + Number(favorevole);
  const contrari = proposta.votiContrari + Number(!favorevole);
  if (favorevoli >= proposta.sogliaQuorum) {
    await proposte.preparaInvio(propostaId, client);
  } else if (contrari >= garanti.length - proposta.sogliaQuorum + 1) {
    await proposte.respingi(propostaId, client); // il quorum non si può più raggiungere
    if (proposta.tipoAzione === 'CANCELLAZIONE_GDPR') {
      await gdpr.rifiuta(proposta.richiestaGdprId, await proposte.motivazionePrimoContrario(propostaId, client), client);
    }
  }
  return proposte.trova(propostaId, opzioni);
}

/** PEC all'ateneo quando la votazione si chiude senza approvazione (voti contrari o scadenza). */
export async function avvisaRespinta({ tipoAzione, contattoIstituzionale, denominazioneUfficiale }) {
  if (tipoAzione === 'ACCREDITAMENTO') {
    await inviaPec(contattoIstituzionale, 'CertiChain: richiesta di accreditamento respinta',
      `La richiesta di accreditamento di "${denominazioneUfficiale}" non è stata approvata dal Consorzio. È possibile presentarne una nuova.`);
  } else if (tipoAzione === 'REVOCA_ENTE') {
    await inviaPec(contattoIstituzionale, 'CertiChain: proposta di revoca respinta',
      `La proposta di revoca dell'accreditamento di "${denominazioneUfficiale}" non è stata approvata. L'ateneo resta accreditato.`);
  }
}

/** Dopo tre invii falliti un Garante può azzerare il contatore e riprovare. */
export async function riesegui(tipi, propostaId) {
  const esito = await inTransazione(async (client) => {
    const proposta = await proposte.trovaEBlocca(propostaId, { tipi, client });
    if (!proposta) throw nonTrovato();
    if (proposta.stato !== 'APPROVED') {
      throw new ErroreApi(409, 'PROPOSTA_NON_ESEGUIBILE', 'Si può eseguire solo una proposta approvata e non ancora eseguita.');
    }
    await proposte.preparaInvio(propostaId, client);
    return { propostaId, stato: 'APPROVED', tentativiInvio: 0 };
  });
  avviaInvio(propostaId);
  return esito;
}

// ---- Azioni del Consorzio (§5.5) ----

/** Una proposta per ogni certificato (D-20). Salta quelli che ne hanno già una in corso. */
export async function creaRiemissioni({ richiestaId, enteId, certificateIds, garantePromotoreId }, client) {
  const create = [];
  for (const certificateId of certificateIds) {
    if (await recovery.propostaAttiva(richiestaId, certificateId, client)) continue;
    const proposta = await nuovaProposta({
      tipoAzione: 'RIEMISSIONE_SBT', enteId, garantePromotoreId, richiestaRecoveryId: richiestaId, certificateIds: [certificateId],
    });
    await proposte.inserisci(proposta, client);
    create.push(proposta.propostaId);
  }
  return create;
}

/** Una sola proposta con tutti i certificati della richiesta (D-20), nel limite di 50 del contratto. */
export async function creaCancellazione({ richiestaId, enteId, garantePromotoreId }, client) {
  if (await gdpr.propostaAttiva(richiestaId, client)) return [];
  const certificateIds = (await gdpr.daCancellare(richiestaId, client)).slice(0, MAX_BATCH_GDPR);
  if (certificateIds.length === 0) return [];
  const proposta = await nuovaProposta({
    tipoAzione: 'CANCELLAZIONE_GDPR', enteId, garantePromotoreId, richiestaGdprId: richiestaId, certificateIds,
  });
  await proposte.inserisci(proposta, client);
  return [proposta.propostaId];
}

/** Subito dopo IssuerRevoked: il Consorzio prende in carico recovery e GDPR ancora aperti dell'ateneo. */
export async function prendiInCaricoEnte(enteId, client) {
  for (const { richiestaId, certificateId } of await recovery.apertePerEnte(enteId, client)) {
    await creaRiemissioni({ richiestaId, enteId, certificateIds: [certificateId] }, client);
  }
  for (const richiestaId of await gdpr.pendentiPerEnte(enteId, client)) {
    await creaCancellazione({ richiestaId, enteId }, client);
  }
}

/** POST /consortium-actions: riapre una proposta respinta o scaduta. */
export async function riapriAzione({ tipoAzione, richiestaId, enteId }, garante) {
  return inTransazione(async (client) => {
    const ente = await enti.trovaPerId(enteId, client);
    if (!ente) throw nonTrovato();
    if (ente.statoAccreditamento !== 'REVOKED') {
      throw new ErroreApi(409, 'ENTE_NON_REVOCATO', "L'ateneo è ancora attivo: deve agire l'ateneo stesso.");
    }
    const riemissione = tipoAzione === 'RIEMISSIONE_SBT';
    const richiesta = await (riemissione ? recovery : gdpr).trovaEBlocca(richiestaId, client);
    if (!richiesta || (!riemissione && richiesta.enteId !== enteId)) throw nonTrovato();
    if (!['PENDING', 'IN_CORSO'].includes(richiesta.stato)) {
      throw new ErroreApi(409, 'STATO_NON_VALIDO', 'La richiesta è già chiusa.');
    }
    const certificateIds = riemissione
      ? (await recovery.daRiemettere(richiestaId, enteId, client)).map((c) => c.certificateId)
      : await gdpr.daCancellare(richiestaId, client);
    if (certificateIds.length === 0) {
      throw new ErroreApi(409, 'NESSUN_CERTIFICATO_VALIDO', 'Non ci sono certificati su cui agire.');
    }
    const dati = { richiestaId, enteId, certificateIds, garantePromotoreId: garante.id };
    const propostaIds = await (riemissione ? creaRiemissioni : creaCancellazione)(dati, client);
    if (propostaIds.length === 0) throw propostaGiaAttiva();
    return { propostaIds };
  });
}

// ---- Vista JSON (§5.4 e §5.5) ----

function vista(p, numeroGaranti) {
  return {
    propostaId: p.propostaId,
    tipoAzione: p.tipoAzione,
    stato: p.stato,
    ente: {
      id: p.enteId,
      denominazioneUfficiale: p.denominazioneUfficiale,
      codiceAteneo: p.codiceAteneo,
      contattoIstituzionale: p.contattoIstituzionale,
      walletAddress: p.walletEnte,
      statoAccreditamento: p.statoAccreditamento,
    },
    motivazione: p.motivazione,
    dataCompromissione: p.dataCompromissione,
    sogliaQuorum: p.sogliaQuorum,
    numeroGaranti,
    votiFavorevoli: p.votiFavorevoli,
    votiContrari: p.votiContrari,
    votoEspresso: { true: 'APPROVE', false: 'REJECT' }[p.votoGarante] ?? null,
    dataCreazione: p.dataCreazione,
    dataScadenza: p.dataScadenza,
    scadenzaFirma: p.scadenzaFirma,
    tentativiInvio: p.tentativiInvio,
    ultimoErrore: p.ultimoErrore,
    txHash: p.txHash,
    ...(TIPI_CONSORZIO.includes(p.tipoAzione) && {
      richiestaId: p.richiestaRecoveryId ?? p.richiestaGdprId,
      certificateIds: p.certificateIds,
      nuovoWallet: p.nuovoWallet,
    }),
  };
}
