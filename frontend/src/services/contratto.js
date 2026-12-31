// Transazioni firmate dall'ateneo con MetaMask: mint, revoke, riemissione e burn (D-18).
import { Contract, isError } from 'ethers';
import { ABI, deployment } from '../config.js';
import { ErroreWallet } from './errori.js';
import { simula } from './letturaChain.js';
import { firmatario, traduciErroreWallet } from './metamask.js';

const ATTESA_RICEVUTA_MS = 180_000;
/** Errori dopo i quali è certo che nessuna transazione è partita: si può annullare subito. */
const NULLA_INVIATO = ['FIRMA_RIFIUTATA', 'FONDI_INSUFFICIENTI'];

/**
 * Esegue una transazione e tiene informato il Backend, con le regole di §5.6:
 * firma rifiutata → "annulla"; inviata → "registra" subito il txHash; fallita → "annulla".
 * Se l'esito è incerto non si annulla nulla: ci pensano i job del Backend leggendo la blockchain.
 *
 * @param {object} dati
 * @param {'mintSBT' | 'revoke' | 'burnAndReissueSBT' | 'burnForGDPR'} dati.metodo
 * @param {unknown[]} dati.argomenti
 * @param {string} dati.wallet account dell'ateneo, che deve essere quello attivo in MetaMask
 * @param {(txHash: string) => Promise<unknown>} dati.registra
 * @param {(causa: 'FIRMA_RIFIUTATA' | 'TX_FALLITA') => Promise<unknown>} dati.annulla
 * @param {(fase: 'FIRMA' | 'CONFERMA') => void} [dati.suFase]
 * @returns {Promise<string>} hash della transazione riuscita
 */
export async function eseguiTransazione({ metodo, argomenti, wallet, registra, annulla, suFase = () => {} }) {
  suFase('FIRMA');
  let firma;
  try {
    firma = await firmatario(wallet);
    await simula(metodo, argomenti, wallet);
  } catch (errore) {
    await annulla('FIRMA_RIFIUTATA').catch(() => {}); // MetaMask non ha ancora chiesto la firma: nulla è partito
    throw errore;
  }
  let transazione;
  try {
    transazione = await new Contract(deployment.CertiChain, ABI, firma)[metodo](...argomenti);
  } catch (errore) {
    const tradotto = traduciErroreWallet(errore);
    if (NULLA_INVIATO.includes(tradotto.codice)) await annulla('FIRMA_RIFIUTATA').catch(() => {});
    throw tradotto;
  }

  suFase('CONFERMA');
  // Se il Backend non riceve il txHash non è grave: scopre comunque la transazione dagli eventi.
  await registra(transazione.hash).catch(() => {});
  try {
    await transazione.wait(1, ATTESA_RICEVUTA_MS);
    return transazione.hash;
  } catch (errore) {
    // L'utente ha premuto "Accelera" in MetaMask: è la stessa operazione con un altro hash.
    if (isError(errore, 'TRANSACTION_REPLACED') && !errore.cancelled && errore.receipt.status === 1) {
      await registra(errore.replacement.hash).catch(() => {});
      return errore.replacement.hash;
    }
    if (isError(errore, 'CALL_EXCEPTION')) {
      await annulla('TX_FALLITA').catch(() => {});
      throw new ErroreWallet('TX_FALLITA', 'La blockchain ha rifiutato la transazione: non è stato modificato nulla.');
    }
    throw new ErroreWallet('ESITO_INCERTO', 'La conferma tarda ad arrivare. Non ripetere l’operazione: lo stato si aggiornerà da solo.');
  }
}
