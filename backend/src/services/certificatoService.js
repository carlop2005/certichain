// UC-03 (emissione), UC-04 (revoca) e UC-07 (download).
import { env } from '../config/env.js';
import { erroreSicuro, logger } from '../config/logger.js';
import { provider } from '../config/provider.js';
import { inTransazione } from '../db/pool.js';
import * as audit from '../db/repositories/auditRepository.js';
import * as certificati from '../db/repositories/certificatoRepository.js';
import * as gdpr from '../db/repositories/gdprRepository.js';
import * as recovery from '../db/repositories/recoveryRepository.js';
import * as rimozioni from '../db/repositories/rimozioneRepository.js';
import * as titolari from '../db/repositories/titolareRepository.js';
import { ErroreApi, nonTrovato, servizioNonDisponibile } from '../utils/errori.js';
import { idCasuale } from '../utils/formati.js';
import { aggiungiPaginaVerifica, apriPdf, calcolaSaltedHash, cifraPdf } from './pdfService.js';
import { completaSePossibile } from './recoveryService.js';
import { avviaRimozioni } from './rimozioneService.js';

const statoNonValido = () => new ErroreApi(409, 'STATO_NON_VALIDO', "Il certificato non è nello stato giusto per questa operazione.");
const transazioneInCorso = () =>
  new ErroreApi(409, 'TRANSAZIONE_IN_CORSO', 'La transazione potrebbe ancora riuscire: attendi la conferma.');
const giaEmesso = () => new ErroreApi(409, 'CERTIFICATO_GIA_EMESSO', 'Il certificato è già stato emesso sulla blockchain.');
const giaRevocato = () => new ErroreApi(409, 'CERTIFICATO_GIA_REVOCATO', 'Il certificato è già stato revocato sulla blockchain.');
const nonScaricabile = () => new ErroreApi(403, 'CERTIFICATO_NON_SCARICABILE', 'Questo certificato non si può scaricare.');
const nonTitolare = () => new ErroreApi(403, 'NON_TITOLARE', 'Non sei il titolare di questo certificato.');

// ---- UC-03: emissione ----

export async function cercaStudente(codiceFiscale) {
  const studente = await titolari.trovaPerCodiceFiscale(codiceFiscale);
  if (!studente) throw new ErroreApi(404, 'STUDENTE_NON_TROVATO', 'Nessuno studente registrato con questo codice fiscale.');
  const { id, nome, cognome, walletAddress } = studente;
  return { titolareId: id, nome, cognome, walletAddress };
}

/** Prepara i dati da passare a mintSBT, nell'ordine di §5.6. */
export async function prepara(ente, dati, pdf) {
  const documento = await apriPdf(pdf);
  if (!(await provider.blockchain.enteAccreditato(ente.walletAddress))) {
    throw new ErroreApi(403, 'ENTE_NON_ACCREDITATO', "L'ateneo non risulta accreditato sulla blockchain.");
  }

  const certificateId = idCasuale();
  const salt = idCasuale();
  await inTransazione(async (client) => {
    await controllaEmissione(ente, dati, client);
    await certificati.inserisciPreliminare(
      { ...dati, certificateId, salt, enteId: ente.id, walletTitolare: dati.studentWallet },
      client
    );
    await audit.registra(
      { certificateId, operatoreWallet: ente.walletAddress, operatoreId: dati.operatoreId, azione: 'PREPARA_EMISSIONE' },
      client
    );
  });

  try {
    const definitivo = await aggiungiPaginaVerifica(documento, certificateId, salt); // da qui i byte non cambiano più
    const saltedHash = calcolaSaltedHash(definitivo, salt);
    const keyId = await provider.kms.generaChiaveAES(certificateId);
    await certificati.salvaChiave(certificateId, keyId); // subito: se il server cade, il job sa che cosa distruggere
    const cifrato = cifraPdf(definitivo, await provider.kms.recuperaChiaveAES(keyId));
    const cidIPFS = await provider.ipfs.caricaFileCifrato(cifrato).catch(() => {
      throw new ErroreApi(503, 'ERRORE_IPFS', 'Archivio dei documenti non disponibile: nessun dato è stato salvato, riprova.');
    });
    const deadline = Math.floor(Date.now() / 1000) + env.DEADLINE_MINT_MINUTI * 60;
    await certificati.salvaFile(certificateId, { cidIPFS, saltedHash, deadline });
    return { certificateId, saltedHash, studentWallet: dati.studentWallet, deadline };
  } catch (errore) {
    logger.error({ certificateId, errore: erroreSicuro(errore) }, 'Emissione annullata');
    // Se anche l'annullamento fallisce (es. database spento) ci pensa il job J2.
    await inTransazione((client) => annullaPreliminare(certificateId, client)).then(avviaRimozioni, () => {});
    throw errore instanceof ErroreApi ? errore : servizioNonDisponibile();
  }
}

async function controllaEmissione(ente, { titolareId, studentWallet, previousCertificateId }, client) {
  await titolari.blocca(titolareId, client);
  const studente = await titolari.trovaPerId(titolareId, client);
  if (!studente) throw nonTrovato();
  if (studente.walletAddress !== studentWallet) {
    throw new ErroreApi(409, 'WALLET_NON_CORRISPONDENTE', 'Il wallet indicato non è quello registrato dallo studente.');
  }
  if (await recovery.trovaAttiva(titolareId, client)) {
    throw new ErroreApi(409, 'RECOVERY_IN_CORSO', 'Lo studente sta cambiando wallet: attendi la fine del recupero.');
  }
  if (await gdpr.esisteAttiva(titolareId, ente.id, client)) {
    throw new ErroreApi(409, 'RICHIESTA_GDPR_IN_CORSO', "Lo studente ha chiesto a questo ateneo la cancellazione dei dati.");
  }
  if (previousCertificateId) {
    const precedente = await certificati.trovaEBlocca(previousCertificateId, client);
    const sostituito = await certificati.giaSostituito(previousCertificateId, client);
    if (precedente?.stato !== 'REVOKED' || precedente.enteId !== ente.id || precedente.titolareId !== titolareId || sostituito) {
      throw new ErroreApi(400, 'CERTIFICATO_PRECEDENTE_NON_VALIDO',
        'Il certificato da sostituire deve essere revocato, dello stesso studente e non ancora sostituito.');
    }
  }
}

/** Salva il txHash del conio. Risponde 200 anche se il lettore eventi ha già confermato la stessa transazione. */
export async function registraTxEmissione(ente, certificateId, txHash) {
  return inTransazione(async (client) => {
    const certificato = await delMioAteneo(ente, certificateId, client);
    if (certificato.stato === 'PRELIMINARE') await certificati.salvaTxEmissione(certificateId, txHash, client);
    else if (certificato.txHashEmissione !== txHash) throw statoNonValido();
    return { certificateId, stato: certificato.stato, txHash };
  });
}

export async function annullaEmissione(ente, certificateId, causa) {
  const giaOnChain = await inTransazione(async (client) => {
    const certificato = await delMioAteneo(ente, certificateId, client);
    if (certificato.stato !== 'PRELIMINARE') throw giaEmesso();
    if ((await provider.blockchain.getStato(certificateId)) !== 0) {
      await finalizzaDaChain(certificateId, client);
      return true; // l'errore si lancia fuori, altrimenti la transazione SQL verrebbe annullata
    }
    await controllaAnnullabile(certificato.txHashEmissione, causa);
    await annullaPreliminare(certificateId, client);
    return false;
  });
  if (giaOnChain) throw giaEmesso();
  avviaRimozioni();
  return { certificateId, annullato: true };
}

/** Tabella "Regole del rollback" di §5.6, dopo aver escluso che l'operazione sia già riuscita. */
async function controllaAnnullabile(txHash, causa) {
  if (causa === 'FIRMA_RIFIUTATA' && !txHash) return;
  if (causa === 'TX_FALLITA' && txHash && (await provider.blockchain.statoTransazione(txHash)) === 'FALLITA') return;
  throw transazioneInCorso();
}

/** Elimina un'emissione mai avvenuta e mette in coda la distruzione di chiave e file. */
export async function annullaPreliminare(certificateId, client) {
  const certificato = await certificati.trovaEBlocca(certificateId, client);
  if (certificato?.stato !== 'PRELIMINARE') return;
  await rimozioni.inserisciDaCertificato(certificateId, null, client);
  await certificati.eliminaPreliminare(certificateId, client);
  await completaSePossibile(certificato.titolareId, client);
}

/**
 * PRELIMINARE → VALID, con i dati della blockchain. Idempotente.
 * @param {{ certificateId: string, issuer: string, saltedHash: string, tokenId: string, timestamp: number, txHash?: string }} dati
 */
export async function finalizzaEmissione(dati, client) {
  const { certificateId } = dati;
  const certificato = await certificati.trovaEBlocca(certificateId, client);
  if (certificato && certificato.stato !== 'PRELIMINARE') return;
  if (certificato?.walletEnte !== dati.issuer || certificato.saltedHash !== dati.saltedHash) {
    logger.error({ certificateId, grave: true }, 'Certificato on-chain assente o diverso nel database: nessuna modifica');
    return;
  }
  await certificati.confermaEmissione(dati, client);
  await audit.registra({ certificateId, operatoreWallet: dati.issuer, azione: 'EMISSIONE_CONFERMATA' }, client);
  // Coniato mentre lo studente ha un recovery aperto: va riemesso anche questo (§5.7).
  const recoveryAttivo = await recovery.trovaAttiva(certificato.titolareId, client);
  if (recoveryAttivo) await recovery.aggiungiCertificato(recoveryAttivo.richiestaId, certificateId, client);
}

async function finalizzaDaChain(certificateId, client) {
  await finalizzaEmissione({ certificateId, ...(await provider.blockchain.getCertificato(certificateId)) }, client);
}

/** Job J2, per un solo certificato. */
export async function controllaEmissioneScaduta(certificateId, timestampUltimoBlocco) {
  await inTransazione(async (client) => {
    const certificato = await certificati.trovaEBlocca(certificateId, client);
    if (certificato?.stato !== 'PRELIMINARE') return;
    if ((await provider.blockchain.getStato(certificateId)) !== 0) {
      await finalizzaDaChain(certificateId, client);
    } else if (certificato.deadlineMint === null || timestampUltimoBlocco > certificato.deadlineMint) {
      // Dopo la deadline il contratto rifiuta il conio per sempre (D-14).
      // Senza deadline la preparazione si è interrotta: il Frontend non ha mai ricevuto l'hash da coniare.
      await annullaPreliminare(certificateId, client);
    }
  });
}

// ---- UC-04: revoca ----

export async function avviaRevoca(ente, certificateId, { motivazione, operatoreId }) {
  return inTransazione(async (client) => {
    const certificato = await certificati.trovaEBlocca(certificateId, client);
    if (!certificato) throw nonTrovato();
    if (certificato.enteId !== ente.id) {
      throw new ErroreApi(403, 'NON_EMITTENTE_ORIGINALE', "Solo l'ateneo che ha emesso il certificato può revocarlo.");
    }
    if (certificato.stato !== 'VALID') throw statoNonValido();
    if (certificato.revocaInCorso) throw new ErroreApi(409, 'REVOCA_GIA_IN_CORSO', 'La revoca è già in corso.');
    const praticaId = await certificati.inserisciPratica({ certificateId, motivazione }, client);
    await audit.registra(
      { certificateId, operatoreWallet: ente.walletAddress, operatoreId, azione: 'RICHIESTA_REVOCA' },
      client
    );
    return { praticaId, certificateId, statoPratica: 'PENDING_REVOCATION' };
  });
}

export async function registraTxRevoca(ente, certificateId, txHash) {
  return inTransazione(async (client) => {
    const certificato = await delMioAteneo(ente, certificateId, client);
    if (certificato.revocaInCorso) await certificati.salvaTxPratica(certificateId, txHash, client);
    else if (certificato.stato !== 'REVOKED' || certificato.txHashRevoca !== txHash) throw statoNonValido();
    return { certificateId, stato: certificato.stato, txHash };
  });
}

export async function annullaRevoca(ente, certificateId, causa) {
  const giaOnChain = await inTransazione(async (client) => {
    const certificato = await delMioAteneo(ente, certificateId, client);
    if (certificato.stato === 'REVOKED') throw giaRevocato();
    if (!certificato.revocaInCorso) throw nonTrovato();
    if ((await provider.blockchain.getStato(certificateId)) === 2) {
      await finalizzaRevoca({ certificateId }, client);
      return true;
    }
    await controllaAnnullabile(certificato.txHashPratica, causa);
    await certificati.eliminaPratica(certificateId, client);
    return false;
  });
  if (giaOnChain) throw giaRevocato();
  return { certificateId, annullato: true };
}

/** VALID → REVOKED. Idempotente. @param {{ certificateId: string, txHash?: string }} dati */
export async function finalizzaRevoca({ certificateId, txHash }, client) {
  const certificato = await certificati.trovaEBlocca(certificateId, client);
  if (!certificato || certificato.stato === 'PRELIMINARE') {
    logger.error({ certificateId, grave: true }, 'Revoca on-chain di un certificato non presente come VALID');
    return;
  }
  if (certificato.stato !== 'VALID') return;
  await certificati.confermaRevoca({ certificateId, txHash }, client);
  await audit.registra({ certificateId, operatoreWallet: certificato.walletEnte, azione: 'REVOCA_CONFERMATA' }, client);
  await completaSePossibile(certificato.titolareId, client); // un certificato in meno da riemettere
}

/** Job J3, per una sola pratica. */
export async function controllaRevocaScaduta(certificateId) {
  await inTransazione(async (client) => {
    const certificato = await certificati.trovaEBlocca(certificateId, client);
    if (!certificato?.revocaInCorso) return;
    if ((await provider.blockchain.getStato(certificateId)) === 2) {
      await finalizzaRevoca({ certificateId }, client);
      return;
    }
    const tx = certificato.txHashPratica;
    if (tx && (await provider.blockchain.statoTransazione(tx)) === 'IN_ATTESA') return;
    await certificati.eliminaPratica(certificateId, client);
  });
}

/**
 * Dopo IssuerRevoked: conii e revoche preliminari non possono più riuscire, si annullano senza aspettare la deadline.
 */
export async function annullaOperazioniEnte(enteId, client) {
  for (const certificateId of await certificati.preliminariEnte(enteId, client)) {
    if ((await provider.blockchain.getStato(certificateId)) !== 0) await finalizzaDaChain(certificateId, client);
    else await annullaPreliminare(certificateId, client);
  }
  for (const certificateId of await certificati.praticheEnte(enteId, client)) {
    if ((await provider.blockchain.getStato(certificateId)) === 2) await finalizzaRevoca({ certificateId }, client);
    else await certificati.eliminaPratica(certificateId, client);
  }
}

// ---- Lettura e UC-07 ----

export async function elenca(utente) {
  const righe = await (utente.ruolo === 'ISSUER' ? certificati.elencaPerEnte : certificati.elencaPerTitolare)(utente.id);
  return righe.map((certificato) => vista(certificato, utente.ruolo));
}

export async function dettaglio(utente, certificateId) {
  const certificato = await certificati.trova(certificateId);
  const visibile =
    utente.ruolo === 'ISSUER'
      ? certificato?.enteId === utente.id
      : certificato?.titolareId === utente.id && certificato.stato !== 'PRELIMINARE';
  if (!visibile) throw nonTrovato();
  return vista(certificato, utente.ruolo);
}

export async function elencaAudit(ente, certificateId) {
  const certificato = await certificati.trova(certificateId);
  if (certificato?.enteId !== ente.id) throw nonTrovato();
  return audit.elenca(certificateId);
}

/** Ordine obbligatorio (§5.6): database → blockchain → solo ora IPFS e KMS. */
export async function scarica(studente, certificateId) {
  const certificato = await certificati.trova(certificateId);
  if (!certificato || certificato.stato === 'PRELIMINARE') throw nonTrovato();
  if (certificato.titolareId !== studente.id) throw nonTitolare();
  if (certificato.stato !== 'VALID') throw nonScaricabile();
  if ((await provider.blockchain.getCertificateOwner(certificateId)) !== studente.walletAddress) throw nonTitolare();
  if ((await provider.blockchain.getStato(certificateId)) !== 1) throw nonScaricabile();

  const { cidIPFS, keyIdKMS } = await certificati.riferimentiFile(certificateId);
  const cifrato = await provider.ipfs.scaricaFileCifrato(cidIPFS);
  const chiave = await provider.kms.recuperaChiaveAES(keyIdKMS);
  return {
    encryptedPDF: cifrato.toString('base64'),
    aesKey: chiave.toString('base64'),
    nomeFile: `certificato_${certificateId.slice(2, 10)}.pdf`,
  };
}

/** Un certificato di un altro ateneo risulta "non trovato", come da §5.1. */
async function delMioAteneo(ente, certificateId, client) {
  const certificato = await certificati.trovaEBlocca(certificateId, client);
  if (certificato?.enteId !== ente.id) throw nonTrovato();
  return certificato;
}

/** Campi elencati uno per uno: Salt, CID e keyId non devono mai uscire da qui. */
function vista(c, ruolo) {
  return {
    certificateId: c.certificateId,
    tokenIdSBT: c.tokenIdSBT,
    titoloStudio: c.titoloStudio,
    dataConseguimento: c.dataConseguimento,
    dataEmissione: c.dataEmissione,
    stato: c.stato,
    revocaInCorso: c.revocaInCorso,
    motivoRevoca: ruolo === 'ISSUER' ? c.motivoRevoca : null,
    previousCertificateId: c.previousCertificateId,
    walletTitolare: c.walletTitolare,
    ente: { id: c.enteId, denominazioneUfficiale: c.denominazioneUfficiale, codiceAteneo: c.codiceAteneo },
    titolare: c.titolareId && { id: c.titolareId, nome: c.nome, cognome: c.cognome },
    txHash: c.txHashEmissione,
  };
}
