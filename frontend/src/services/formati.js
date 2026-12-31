// Come mostrare i dati a schermo.
import { getAddress } from 'ethers';

export const data = (valore) => (valore ? new Date(valore).toLocaleDateString('it-IT') : '—');
export const dataOra = (valore) => (valore ? new Date(valore).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '—');
/** Data senza orario "AAAA-MM-GG": si riordina il testo, così il fuso orario non la sposta di un giorno. */
export const giorno = (valore) => (valore ? valore.slice(0, 10).split('-').reverse().join('/') : '—');
export const breve = (valore) => (valore ? `${valore.slice(0, 8)}…${valore.slice(-6)}` : '—');
/** Indirizzo con le maiuscole EIP-55, come lo mostra MetaMask. */
export const indirizzo = (valore) => (valore ? getAddress(valore) : '—');
