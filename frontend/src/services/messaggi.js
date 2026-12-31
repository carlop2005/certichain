// Messaggio di prova di possesso del wallet (§6.4), usato in UC-01, UC-05 e UC-11.
import { getAddress } from 'ethers';
import { CHAIN_ID } from '../config.js';
import { firmaTesto } from './metamask.js';

/** Deve essere identico, carattere per carattere, a quello che il Backend ricostruisce. */
export function messaggioPossesso({ operazione, wallet, riferimento, emessoIl }) {
  return [
    'CertiChain - Prova di possesso del wallet',
    `Operazione: ${operazione}`,
    `Wallet: ${getAddress(wallet)}`,
    `Chain ID: ${CHAIN_ID}`,
    `Riferimento: ${riferimento}`,
    `Emesso il: ${emessoIl}`,
  ].join('\n');
}

/** @param {{ operazione: 'ACCREDITAMENTO' | 'RECOVERY' | 'REGISTRAZIONE', wallet: string, riferimento: string }} dati */
export async function firmaPossesso(dati) {
  const emessoIl = new Date().toISOString();
  const firma = await firmaTesto(messaggioPossesso({ ...dati, emessoIl }), dati.wallet);
  return { emessoIl, firma };
}
