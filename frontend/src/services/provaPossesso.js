// UC-08 (lo studente crea la prova) e UC-10 (il verificatore la controlla). Tutto nel browser, senza Backend.
import { verifyTypedData } from 'ethers';
import { CHAIN_ID, EIP712, deployment } from '../config.js';
import { FORMATO_ID, FORMATO_NONCE } from './cripto.js';
import { leggiProprietario } from './letturaChain.js';
import { firmaDati } from './metamask.js';

const DURATA_S = 300; // RS-4.3
const TOLLERANZA_S = 60; // orologi leggermente diversi

/** Dominio DELLA PIATTAFORMA: mai quello contenuto nella prova ricevuta. */
const dominio = { ...EIP712.provaPossesso.domain, chainId: CHAIN_ID, verifyingContract: deployment.CertiChain };
const tipi = EIP712.provaPossesso.types;
const adessoS = () => Math.floor(Date.now() / 1000);

/** @returns {Promise<string>} testo JSON da consegnare al verificatore, separato dal PDF */
export async function creaProva({ certificateId, nonce, wallet }) {
  const payload = { certificateId, nonce, scadenza: adessoS() + DURATA_S };
  const firmaEIP712 = await firmaDati({ dominio, tipi, messaggio: payload }, wallet);
  return JSON.stringify({ payload, firmaEIP712 }, null, 2);
}

/**
 * Controlli di §4.5, nell'ordine.
 * @param {{ testo: string, certificateId: string, nonceAtteso: string | null }} dati nonceAtteso: sfida creata dal verificatore
 * @returns {Promise<{ valida: boolean, motivo?: string, debole?: boolean, indirizzo?: string }>}
 */
export async function verificaProva({ testo, certificateId, nonceAtteso }) {
  const prova = interpreta(testo);
  const no = (motivo) => ({ valida: false, motivo });
  if (!prova) return no('Il testo incollato non è una prova di possesso CertiChain.');
  const { payload, firmaEIP712 } = prova;

  if (payload.certificateId !== certificateId) return no('La prova riguarda un altro certificato.');
  if (nonceAtteso && payload.nonce !== nonceAtteso) return no('Il codice sfida non è quello che hai generato tu: la prova potrebbe essere vecchia o copiata.');
  const adesso = adessoS();
  if (adesso > payload.scadenza) return no('La prova è scaduta: vale 5 minuti. Chiedine una nuova.');
  if (payload.scadenza > adesso + DURATA_S + TOLLERANZA_S) return no('La prova ha una scadenza troppo lontana: non è accettabile.');

  let indirizzo;
  try {
    indirizzo = verifyTypedData(dominio, tipi, payload, firmaEIP712);
  } catch {
    return no('La firma non è valida.');
  }
  const proprietario = await leggiProprietario(certificateId);
  if (!proprietario || proprietario.toLowerCase() !== indirizzo.toLowerCase()) {
    return no('Chi ha firmato NON possiede questo certificato (oppure la prova è stata modificata).');
  }
  return { valida: true, debole: !nonceAtteso, indirizzo };
}

/** Accetta solo il formato esatto di §4.5; qualunque altra cosa diventa null. */
function interpreta(testo) {
  try {
    const { payload, firmaEIP712 } = JSON.parse(testo);
    const { certificateId, nonce, scadenza } = payload;
    const giusto =
      FORMATO_ID.test(certificateId) && FORMATO_NONCE.test(nonce) && Number.isSafeInteger(scadenza) && /^0x[0-9a-f]{130}$/i.test(firmaEIP712);
    return giusto ? { payload: { certificateId, nonce, scadenza }, firmaEIP712 } : null;
  } catch {
    return null;
  }
}
