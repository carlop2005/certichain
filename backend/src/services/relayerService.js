// Invio al Multi-Sig delle proposte approvate (§5.4). Lo stato EXECUTED lo assegna solo il lettore eventi.
import { erroreSicuro, logger } from '../config/logger.js';
import { provider } from '../config/provider.js';
import * as proposte from '../db/repositories/propostaRepository.js';
import { avvisaGaranti } from '../utils/pec.js';

const MAX_TENTATIVI = 3;
const ATTESE_S = [30, 120]; // dopo il primo e dopo il secondo fallimento; dopo il terzo ci si ferma
const inLavorazione = new Set(); // evita che il job e il voto inviino insieme la stessa proposta

/** Fa partire l'invio senza far aspettare chi ha votato. Se qualcosa va storto ci riprova il job J5. */
export function avviaInvio(propostaId) {
  invia(propostaId).catch((errore) => logger.error({ propostaId, errore: erroreSicuro(errore) }, 'Relayer interrotto'));
}

/** Job J5: invia o ritenta tutte le proposte approvate in attesa. */
export async function inviaTutte() {
  for (const propostaId of await proposte.daInviare()) {
    await invia(propostaId).catch((errore) => logger.error({ propostaId, errore: erroreSicuro(errore) }, 'Relayer interrotto'));
  }
}

async function invia(propostaId) {
  if (inLavorazione.has(propostaId)) return;
  inLavorazione.add(propostaId);
  try {
    const proposta = await proposte.trova(propostaId);
    if (proposta?.stato !== 'APPROVED') return;
    // Già eseguita (anche da altri): non resta che aspettare l'evento.
    if (await provider.blockchain.propostaEseguita(propostaId)) return;

    if (proposta.txHash) {
      const esito = await provider.blockchain.statoTransazione(proposta.txHash);
      if (esito === 'IN_ATTESA' || esito === 'RIUSCITA') return;
      await registraFallimento(proposta, esito === 'FALLITA' ? 'Transazione fallita sulla blockchain' : 'Transazione persa dal nodo');
      return;
    }
    try {
      const txHash = await provider.blockchain.eseguiProposta(proposta, await proposte.firmeFavorevoli(propostaId));
      await proposte.salvaTx(propostaId, txHash);
    } catch (errore) {
      await registraFallimento(proposta, errore.message);
    }
  } finally {
    inLavorazione.delete(propostaId);
  }
}

async function registraFallimento({ propostaId, tentativiInvio, tipoAzione }, messaggio) {
  await proposte.segnaTentativoFallito(propostaId, messaggio, ATTESE_S[tentativiInvio] ?? null);
  if (tentativiInvio + 1 >= MAX_TENTATIVI) {
    await avvisaGaranti('CertiChain: esecuzione on-chain non riuscita',
      `La proposta ${propostaId} (${tipoAzione}) è approvata ma l'invio alla blockchain è fallito ${MAX_TENTATIVI} volte.\nErrore: ${messaggio}\nUn Garante può riprovare dal pannello di controllo.`);
  }
}
