// Collegamento con MetaMask, cambio rete e firme. Nessuna chiave privata passa mai da qui.
import { BrowserProvider, getAddress, isError } from 'ethers';
import { CHAIN_ID, RETE, RPC_URLS } from '../config.js';
import { ErroreWallet } from './errori.js';

const CHAIN_ID_HEX = `0x${CHAIN_ID.toString(16)}`;
const RETE_SCONOSCIUTA = 4902;

export const metamaskPresente = () => typeof window !== 'undefined' && Boolean(window.ethereum);

/** Trasforma gli errori di MetaMask in messaggi chiari. */
export function traduciErroreWallet(errore) {
  if (errore instanceof ErroreWallet) return errore;
  const codice = errore?.info?.error?.code ?? errore?.error?.code ?? errore?.code;
  if (codice === 4001 || isError(errore, 'ACTION_REJECTED')) {
    return new ErroreWallet('FIRMA_RIFIUTATA', 'Hai annullato l’operazione in MetaMask.');
  }
  if (codice === -32002) return new ErroreWallet('IN_ATTESA', 'MetaMask ha già una richiesta aperta: aprilo e completala.');
  if (isError(errore, 'INSUFFICIENT_FUNDS')) {
    return new ErroreWallet('FONDI_INSUFFICIENTI', 'Il wallet non ha abbastanza ETH per pagare la commissione di rete.');
  }
  console.error(errore);
  return new ErroreWallet('ERRORE', 'MetaMask non ha completato l’operazione. Riprova.');
}

async function chiedi(method, params) {
  if (!metamaskPresente()) {
    throw new ErroreWallet('ASSENTE', 'MetaMask non è installato in questo browser. Installalo da metamask.io e ricarica la pagina.');
  }
  return window.ethereum.request({ method, params });
}

/** Porta MetaMask sulla rete della piattaforma, aggiungendola se non la conosce. */
async function assicuraRete() {
  if (Number(await chiedi('eth_chainId')) === CHAIN_ID) return;
  try {
    await chiedi('wallet_switchEthereumChain', [{ chainId: CHAIN_ID_HEX }]);
  } catch (errore) {
    if ((errore?.data?.originalError?.code ?? errore?.code) !== RETE_SCONOSCIUTA) throw errore;
    await chiedi('wallet_addEthereumChain', [
      {
        chainId: CHAIN_ID_HEX,
        chainName: RETE.nome,
        rpcUrls: RPC_URLS,
        nativeCurrency: { name: RETE.valuta, symbol: RETE.valuta, decimals: 18 },
        ...(RETE.esploratore && { blockExplorerUrls: [RETE.esploratore] }),
      },
    ]);
  }
  if (Number(await chiedi('eth_chainId')) !== CHAIN_ID) {
    throw new ErroreWallet('RETE_SBAGLIATA', `Seleziona in MetaMask la rete "${RETE.nome}" e riprova.`);
  }
}

/**
 * Collega MetaMask e restituisce l'account attivo.
 * @param {{ scegliAccount?: boolean }} [opzioni] scegliAccount: riapre la finestra per cambiare account
 * @returns {Promise<string>} indirizzo in formato EIP-55
 */
export async function collega({ scegliAccount = false } = {}) {
  try {
    if (scegliAccount) await chiedi('wallet_requestPermissions', [{ eth_accounts: {} }]);
    const [indirizzo] = await chiedi('eth_requestAccounts');
    await assicuraRete();
    return getAddress(indirizzo);
  } catch (errore) {
    throw traduciErroreWallet(errore);
  }
}

/**
 * Firmatario Ethers. Se si indica "atteso", l'account attivo in MetaMask deve essere proprio quello:
 * altrimenti si firmerebbe con il wallet sbagliato e Backend o contratto rifiuterebbero.
 */
export async function firmatario(atteso) {
  const attivo = await collega();
  if (atteso && attivo.toLowerCase() !== atteso.toLowerCase()) {
    throw new ErroreWallet('ACCOUNT_SBAGLIATO', `In MetaMask è attivo un altro account: seleziona ${getAddress(atteso)} e riprova.`);
  }
  return new BrowserProvider(window.ethereum).getSigner(attivo);
}

/** Firma un testo (personal_sign). */
export async function firmaTesto(testo, atteso) {
  try {
    return await (await firmatario(atteso)).signMessage(testo);
  } catch (errore) {
    throw traduciErroreWallet(errore);
  }
}

/** Firma dati strutturati EIP-712: MetaMask mostra ogni campo prima della firma. */
export async function firmaDati({ dominio, tipi, messaggio }, atteso) {
  try {
    return await (await firmatario(atteso)).signTypedData(dominio, tipi, messaggio);
  } catch (errore) {
    throw traduciErroreWallet(errore);
  }
}

/** Avvisa quando l'utente cambia account in MetaMask. Restituisce la funzione per smettere di ascoltare. */
export function osservaAccount(suCambio) {
  if (!metamaskPresente() || !window.ethereum.on) return () => {};
  const gestore = (account) => suCambio(account[0]?.toLowerCase() ?? null);
  window.ethereum.on('accountsChanged', gestore);
  return () => window.ethereum.removeListener?.('accountsChanged', gestore);
}
