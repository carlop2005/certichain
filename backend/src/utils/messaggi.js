// Testi che gli utenti firmano con MetaMask.
import { getAddress, verifyMessage } from 'ethers';
import { SiweMessage } from 'siwe';
import { env } from '../config/env.js';

/** Durata del nonce di accesso (§5.2). */
export const DURATA_NONCE_MINUTI = 5;

/**
 * Costruisce il messaggio EIP-4361 di UC-12. Con gli stessi dati dà sempre lo stesso testo:
 * per questo al login si può ricostruire, senza fidarsi di un messaggio inviato dal client.
 * @param {{ walletAddress: string, nonce: string, nonceScadenza: Date }} dati
 * @returns {string}
 */
export function costruisciMessaggioAccesso({ walletAddress, nonce, nonceScadenza }) {
  return new SiweMessage({
    domain: new URL(env.FRONTEND_URL).host,
    address: getAddress(walletAddress), // EIP-55, obbligatorio in SIWE
    statement: 'Accesso a CertiChain',
    uri: env.FRONTEND_URL,
    version: '1',
    chainId: env.CHAIN_ID,
    nonce,
    issuedAt: new Date(nonceScadenza.getTime() - DURATA_NONCE_MINUTI * 60_000).toISOString(),
    expirationTime: nonceScadenza.toISOString(),
  }).prepareMessage();
}

const VALIDITA_PROVA_MS = 10 * 60_000;
const TOLLERANZA_OROLOGI_MS = 60_000;

/** Testo della prova di possesso di §6.4: righe separate da \n, nessuna riga vuota né a capo finale. */
export function costruisciMessaggioPossesso({ operazione, walletAddress, riferimento, emessoIl }) {
  return [
    'CertiChain - Prova di possesso del wallet',
    `Operazione: ${operazione}`,
    `Wallet: ${getAddress(walletAddress)}`,
    `Chain ID: ${env.CHAIN_ID}`,
    `Riferimento: ${riferimento}`,
    `Emesso il: ${emessoIl}`,
  ].join('\n');
}

/**
 * Vero se il wallet ha firmato proprio questo messaggio negli ultimi 10 minuti.
 * @param {{ operazione: 'ACCREDITAMENTO' | 'RECOVERY' | 'REGISTRAZIONE', walletAddress: string,
 *           riferimento: string, emessoIl: string, firma: string }} dati
 */
export function possessoVerificato({ firma, ...dati }) {
  const eta = Date.now() - Date.parse(dati.emessoIl);
  if (!(eta < VALIDITA_PROVA_MS && eta > -TOLLERANZA_OROLOGI_MS)) return false;
  return recuperaFirmatario(costruisciMessaggioPossesso(dati), firma) === dati.walletAddress;
}

/**
 * Wallet (minuscolo) che ha firmato il testo, null se la firma è impossibile.
 * Si usa Ethers e non SiweMessage.verify(): quest'ultimo stampa in console anche la firma, vietato da §6.7.
 */
export function recuperaFirmatario(messaggio, firma) {
  try {
    return verifyMessage(messaggio, firma).toLowerCase();
  } catch {
    return null;
  }
}
