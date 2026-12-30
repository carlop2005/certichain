// UC-11: creazione dell'account dello studente con SPID/CIE e un wallet nuovo.
import { inTransazione, vincoloViolato } from '../db/pool.js';
import * as titolari from '../db/repositories/titolareRepository.js';
import * as utenti from '../db/repositories/utenteRepository.js';
import { ErroreApi } from '../utils/errori.js';
import { possessoVerificato } from '../utils/messaggi.js';
import { consumaAsserzione, verificaAsserzione } from '../utils/spid.js';

const profiloEsistente = () =>
  new ErroreApi(409, 'PROFILO_ESISTENTE', 'Esiste già un profilo per questa identità: accedi oppure avvia il recupero del wallet.');

export async function verificaIdentita(asserzioneSpid) {
  const { codiceFiscale, nome, cognome } = await verificaAsserzione(asserzioneSpid);
  if (await titolari.trovaPerCodiceFiscale(codiceFiscale)) throw profiloEsistente();
  return { identitaVerificata: true, nome, cognome };
}

/** @param {{ asserzioneSpid: string, walletAddress: string, emessoIl: string, firmaPossesso: string }} dati */
export async function associaWallet({ asserzioneSpid, walletAddress, emessoIl, firmaPossesso }) {
  const { codiceFiscale, nome, cognome, jti } = await verificaAsserzione(asserzioneSpid);
  const prova = { operazione: 'REGISTRAZIONE', walletAddress, riferimento: jti, emessoIl, firma: firmaPossesso };
  if (!possessoVerificato(prova)) {
    throw new ErroreApi(400, 'FIRMA_NON_VALIDA', 'La firma del wallet non è valida o è scaduta.');
  }

  try {
    return await inTransazione(async (client) => {
      await utenti.bloccaWallet(walletAddress, client);
      if (await titolari.trovaPerCodiceFiscale(codiceFiscale, client)) throw profiloEsistente();
      if (await utenti.walletInUso(walletAddress, client)) {
        throw new ErroreApi(409, 'WALLET_GIA_IN_USO', "L'indirizzo è già associato a un altro profilo.", [
          { campo: 'walletAddress', problema: 'già in uso' },
        ]);
      }
      await consumaAsserzione(jti, client);
      const titolareId = await utenti.inserisci({ walletAddress, ruolo: 'TITOLARE', attivo: true }, client);
      await titolari.inserisci({ id: titolareId, nome, cognome, codiceFiscale }, client);
      return { titolareId, walletAddress, ruolo: 'TITOLARE' };
    });
  } catch (errore) {
    // Due registrazioni contemporanee della stessa persona con wallet diversi.
    if (vincoloViolato(errore, 'titolare_codice_fiscale_hmac_key')) throw profiloEsistente();
    throw errore;
  }
}
