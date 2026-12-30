// UC-05: recupero del wallet perso.
import { provider } from '../config/provider.js';
import { inTransazione } from '../db/pool.js';
import * as audit from '../db/repositories/auditRepository.js';
import * as certificati from '../db/repositories/certificatoRepository.js';
import * as recovery from '../db/repositories/recoveryRepository.js';
import * as titolari from '../db/repositories/titolareRepository.js';
import * as utenti from '../db/repositories/utenteRepository.js';
import { logger } from '../config/logger.js';
import { ErroreApi, nonTrovato } from '../utils/errori.js';
import { possessoVerificato } from '../utils/messaggi.js';
import { consumaAsserzione, verificaAsserzione } from '../utils/spid.js';
import { creaRiemissioni } from './governanceService.js';

const statoNonValido = () => new ErroreApi(409, 'STATO_NON_VALIDO', 'La pratica non è nello stato giusto per questa operazione.');
const nessunCertificato = () => new ErroreApi(409, 'NESSUN_CERTIFICATO_VALIDO', 'Non ci sono certificati validi da riemettere.');

/** @param {{ asserzioneSpid: string, nuovoWallet: string, emessoIl: string, firmaNuovoWallet: string }} dati */
export async function apri({ asserzioneSpid, nuovoWallet, emessoIl, firmaNuovoWallet: firma }) {
  const { codiceFiscale, jti } = await verificaAsserzione(asserzioneSpid);
  const prova = { operazione: 'RECOVERY', walletAddress: nuovoWallet, riferimento: jti, emessoIl, firma };

  const esito = await inTransazione(async (client) => {
    await utenti.bloccaWallet(nuovoWallet, client);
    if (await utenti.walletInUso(nuovoWallet, client)) {
      throw new ErroreApi(409, 'WALLET_GIA_IN_USO', "L'indirizzo è già associato a un altro profilo.", [
        { campo: 'nuovoWallet', problema: 'già in uso' },
      ]);
    }
    const trovato = await titolari.trovaPerCodiceFiscale(codiceFiscale, client);
    if (trovato) await titolari.blocca(trovato.id, client);

    // Questi tre rifiuti restano registrati come REJECTED: si salvano e l'errore si lancia dopo il COMMIT.
    const rifiuta = async (errore) => {
      await recovery.inserisciRifiutata(
        { titolareId: trovato?.id, vecchioWallet: trovato?.walletAddress, nuovoWallet, firma, codiceFiscale },
        client
      );
      return { errore };
    };
    if (!possessoVerificato(prova)) {
      return rifiuta(new ErroreApi(400, 'FIRMA_NON_VALIDA', 'La firma del nuovo wallet non è valida o è scaduta.'));
    }
    if (!trovato) {
      return rifiuta(new ErroreApi(403, 'PROFILO_NON_CORRISPONDENTE', 'Nessun profilo corrisponde a questa identità.'));
    }
    if (await recovery.trovaAttiva(trovato.id, client)) {
      throw new ErroreApi(409, 'RECOVERY_GIA_ATTIVA', 'Hai già un recupero in corso.');
    }
    const validi = (await certificati.riepilogoTitolare(trovato.id, client)).filter((c) => c.stato === 'VALID');
    if (validi.length === 0) return rifiuta(nessunCertificato());

    await consumaAsserzione(jti, client);
    const { richiestaId, stato } = await recovery.inserisci(
      { titolareId: trovato.id, vecchioWallet: trovato.walletAddress, nuovoWallet, firma },
      client
    );
    for (const { certificateId, enteId, statoAccreditamento } of validi) {
      await recovery.aggiungiCertificato(richiestaId, certificateId, client);
      if (statoAccreditamento === 'REVOKED') {
        await creaRiemissioni({ richiestaId, enteId, certificateIds: [certificateId] }, client);
      }
    }
    return { risposta: { richiestaId, stato, certificatiDaRiemettere: validi.length } };
  });
  if (esito.errore) throw esito.errore;
  return esito.risposta;
}

export async function stato(asserzioneSpid) {
  const { codiceFiscale } = await verificaAsserzione(asserzioneSpid);
  const pratica = await recovery.ultimaPerCodiceFiscale(codiceFiscale);
  if (!pratica) throw new ErroreApi(404, 'NESSUNA_RICHIESTA', 'Non risulta alcuna richiesta di recupero.');
  const { richiestaId, stato, totali, riemessi, dataRichiesta } = pratica;
  return { richiestaId, stato, totali, riemessi, dataRichiesta };
}

/** L'ateneo vede i propri certificati, i Garanti quelli degli atenei REVOKED. */
const filtro = (utente) => ({ enteId: utente.ruolo === 'ISSUER' ? utente.id : null });

export async function elenca(utente) {
  return (await recovery.elenca(filtro(utente))).map(vista);
}

export async function dettaglio(utente, richiestaId) {
  const [pratica] = await recovery.elenca({ ...filtro(utente), richiestaId });
  if (!pratica) throw nonTrovato();
  return vista(pratica);
}

export async function approva(ente, richiestaId, operatoreId) {
  return inTransazione(async (client) => {
    const [visibile] = await recovery.elenca({ enteId: ente.id, richiestaId }, client);
    if (!visibile) throw nonTrovato();
    const pratica = await recovery.trovaEBlocca(richiestaId, client);
    if (!['PENDING', 'IN_CORSO'].includes(pratica.stato)) throw statoNonValido();
    const daRiemettere = await recovery.daRiemettere(richiestaId, ente.id, client);
    if (daRiemettere.length === 0) throw nessunCertificato();

    for (const { certificateId, approvatoIl } of daRiemettere) {
      if (approvatoIl) continue; // già approvato: ripetere la chiamata serve solo a riavere l'elenco
      await recovery.approvaCertificato(richiestaId, certificateId, client);
      await audit.registra(
        { certificateId, operatoreWallet: ente.walletAddress, operatoreId, azione: 'APPROVA_RECOVERY' },
        client
      );
    }
    await recovery.mettiInCorso(richiestaId, client);
    return {
      richiestaId,
      stato: 'IN_CORSO',
      nuovoWallet: pratica.nuovoWallet,
      certificateIds: daRiemettere.map((c) => c.certificateId),
    };
  });
}

export async function registraTx(ente, richiestaId, certificateId, txHash) {
  const certificato = await recovery.trovaCertificato(richiestaId, certificateId, ente.id);
  if (!certificato) throw nonTrovato();
  if (!certificato.approvatoIl) {
    throw new ErroreApi(409, 'RECOVERY_NON_APPROVATA', 'Prima di riemettere bisogna approvare la richiesta.');
  }
  // Il lettore eventi può aver già confermato proprio questa transazione.
  const { riemesso } = certificato;
  if (riemesso ? certificato.txHash !== txHash : certificato.stato !== 'VALID') throw statoNonValido();
  await recovery.salvaTxCertificato(richiestaId, certificateId, txHash);
  return { certificateId, riemesso, txHash };
}

export async function registraFallimento(ente, richiestaId, certificateId) {
  const certificato = await recovery.trovaCertificato(richiestaId, certificateId, ente.id);
  if (!certificato) throw nonTrovato();
  const proprietario = await provider.blockchain.getCertificateOwner(certificateId);
  if (certificato.riemesso || proprietario === certificato.nuovoWallet) {
    throw new ErroreApi(409, 'CERTIFICATO_GIA_RIEMESSO', 'Il certificato è già stato riemesso sul nuovo wallet.');
  }
  await recovery.salvaTxCertificato(richiestaId, certificateId, null);
  return { certificateId, riemesso: false };
}

/** Evento SBTReissued. Idempotente. */
export async function finalizzaRiemissione({ certificateId, newWallet, newTokenId, txHash, operatoreWallet }, client) {
  const certificato = await certificati.trovaEBlocca(certificateId, client);
  if (certificato?.stato !== 'VALID') {
    // Rileggendo la catena da capo il certificato può essere già revocato o cancellato: non è un errore.
    if (!certificato) logger.error({ certificateId, grave: true }, 'Riemissione on-chain di un certificato sconosciuto');
    return;
  }
  if (certificato.tokenIdSBT === newTokenId) return;
  await certificati.confermaRiemissione({ certificateId, newWallet, newTokenId }, client);
  await recovery.segnaRiemesso({ certificateId, nuovoWallet: newWallet, txHash }, client);
  await audit.registra({ certificateId, operatoreWallet, azione: 'RIEMISSIONE_CONFERMATA' }, client);

  const pratica = await recovery.trovaAttiva(certificato.titolareId, client);
  if (pratica) await recovery.mettiInCorso(pratica.richiestaId, client); // solo atenei REVOKED: nessuno ha "approvato"
  await completaSePossibile(certificato.titolareId, client);
}

/** Cambia il wallet dello studente solo quando non resta nulla sul vecchio, di nessun ateneo (§5.7). */
export async function completaSePossibile(titolareId, client) {
  const pratica = titolareId && (await recovery.trovaAttiva(titolareId, client));
  if (!pratica || (await recovery.restanoCertificati(titolareId, pratica.nuovoWallet, client))) return;
  await utenti.cambiaWallet(titolareId, pratica.nuovoWallet, client);
  await recovery.completa(pratica.richiestaId, client);
}

function vista(p) {
  return {
    richiestaId: p.richiestaId,
    stato: p.stato,
    dataRichiesta: p.dataRichiesta,
    vecchioWallet: p.vecchioWallet,
    nuovoWallet: p.nuovoWallet,
    titolare: { id: p.titolareId, nome: p.nome, cognome: p.cognome, codiceFiscale: p.codiceFiscale },
    certificati: p.certificati,
  };
}
