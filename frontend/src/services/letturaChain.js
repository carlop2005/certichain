// Letture gratuite dalla blockchain, senza MetaMask e senza Backend (UC-08, UC-09, UC-10).
import { Contract, FetchRequest, Interface, JsonRpcProvider, Network, isError } from 'ethers';
import { ABI, CHAIN_ID, RPC_URLS, deployment } from '../config.js';
import { ErroreContratto, ErroreRete } from './errori.js';

const TIMEOUT_MS = 5000;
const interfaccia = new Interface(ABI);

const contratti = RPC_URLS.map((url) => {
  const richiesta = new FetchRequest(url);
  richiesta.timeout = TIMEOUT_MS;
  const rete = Network.from(CHAIN_ID);
  // Con la rete già dichiarata Ethers non resta in attesa infinita se il nodo è spento.
  const provider = new JsonRpcProvider(richiesta, rete, { staticNetwork: rete, batchMaxCount: 1, cacheTimeout: -1 });
  return new Contract(deployment.CertiChain, ABI, provider);
});

/**
 * Esegue "lettura" sul primo nodo che risponde (RNF-4).
 * Un rifiuto del contratto è una risposta vera e si ferma lì; ogni altro errore fa provare il nodo successivo.
 */
async function leggi(lettura) {
  for (const contratto of contratti) {
    try {
      return await lettura(contratto);
    } catch (errore) {
      if (isError(errore, 'CALL_EXCEPTION') && errore.data) throw erroreContratto(errore.data);
    }
  }
  throw new ErroreRete();
}

/** Traduce i dati di un revert nell'errore di §4.3. */
export function erroreContratto(dati) {
  return new ErroreContratto(interfaccia.parseError(dati)?.name);
}

/**
 * @returns {Promise<{ saltedHash: string, indirizzoEnte: string, denominazione: string, stato: number,
 *   emesso: number, compromissione: number } | null>} null se il certificato non è mai esistito. Date in secondi Unix.
 */
export async function leggiCertificatoOnChain(certificateId) {
  try {
    const dati = await leggi((contratto) => contratto.getCertificateData(certificateId));
    return {
      saltedHash: dati.onChainHash.toLowerCase(),
      indirizzoEnte: dati.issuerAddress,
      denominazione: dati.issuerName,
      stato: Number(dati.status),
      emesso: Number(dati.timestamp),
      compromissione: Number(dati.compromiseDate),
    };
  } catch (errore) {
    if (errore instanceof ErroreContratto && errore.nome === 'CertificatoInesistente') return null;
    throw errore;
  }
}

/** Wallet che possiede il certificato, null se non esiste o è stato cancellato. */
export async function leggiProprietario(certificateId) {
  try {
    return await leggi((contratto) => contratto.getCertificateOwner(certificateId));
  } catch (errore) {
    if (errore instanceof ErroreContratto) return null;
    throw errore;
  }
}

/** Prova a vuoto di una transazione: se il contratto la rifiuterebbe, lo si sa prima di aprire MetaMask. */
export const simula = (metodo, argomenti, mittente) =>
  leggi((contratto) => contratto[metodo].staticCall(...argomenti, { from: mittente }));
