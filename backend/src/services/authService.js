// UC-12: autenticazione con il wallet (EIP-4361, "Sign-In with Ethereum").
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import * as utenti from '../db/repositories/utenteRepository.js';
import { ErroreApi } from '../utils/errori.js';
import { DURATA_NONCE_MINUTI, costruisciMessaggioAccesso, recuperaFirmatario } from '../utils/messaggi.js';

const enteRevocato = () => new ErroreApi(403, 'ENTE_REVOCATO', "L'accreditamento dell'ateneo è stato revocato.");
const nonAutenticato = () => new ErroreApi(401, 'NON_AUTENTICATO', 'Sessione mancante o scaduta: accedi di nuovo.');
// Un solo messaggio per firma errata, nonce scaduto e nonce già usato: non si rivela quale controllo è fallito.
const autenticazioneFallita = () =>
  new ErroreApi(401, 'AUTENTICAZIONE_FALLITA', 'Accesso non riuscito: richiedi un nuovo messaggio e firmalo.');

/**
 * Prepara il messaggio che l'utente firma con MetaMask.
 * @param {string} walletAddress in minuscolo
 * @returns {Promise<{ messaggio: string, nonceScadenza: string }>}
 */
export async function richiediNonce(walletAddress) {
  const utente = await utenti.trovaPerWallet(walletAddress);
  if (utente?.statoAccreditamento === 'REVOKED') throw enteRevocato();
  if (utente?.statoAccreditamento === 'PENDING') {
    throw new ErroreApi(403, 'ENTE_NON_ATTIVO', "La richiesta di accreditamento dell'ateneo è ancora in valutazione.");
  }

  const nuovoNonce = randomBytes(16).toString('hex'); // 32 caratteri esadecimali
  const salvato = utente?.attivo ? await utenti.ottieniNonce(utente.id, nuovoNonce, DURATA_NONCE_MINUTI) : null;
  if (!salvato) {
    throw new ErroreApi(401, 'WALLET_NON_CENSITO', 'Questo wallet non è associato ad alcun profilo CertiChain.');
  }

  return {
    messaggio: costruisciMessaggioAccesso({ walletAddress, ...salvato }),
    nonceScadenza: salvato.nonceScadenza.toISOString(),
  };
}

/**
 * Verifica la firma, consuma il nonce ed emette il JWT.
 * @param {{ walletAddress: string, signature: string }} dati
 */
export async function login({ walletAddress, signature }) {
  const utente = await utenti.trovaPerWallet(walletAddress);
  if (utente?.statoAccreditamento === 'REVOKED') throw enteRevocato();
  if (!utente?.nonceAuth) throw autenticazioneFallita();

  const messaggio = costruisciMessaggioAccesso({
    walletAddress,
    nonce: utente.nonceAuth,
    nonceScadenza: utente.nonceScadenza,
  });
  // Prima la firma, poi il consumo: una firma sbagliata inviata da un estraneo non annulla il login altrui.
  if (recuperaFirmatario(messaggio, signature) !== walletAddress) throw autenticazioneFallita();
  if (!(await utenti.consumaNonce(utente.id, utente.nonceAuth))) throw autenticazioneFallita();

  const token = jwt.sign({ ruolo: utente.ruolo, walletAddress }, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: utente.id,
    expiresIn: '2h',
  });
  return { token, utente: { id: utente.id, ruolo: utente.ruolo, walletAddress } };
}

/**
 * Controlla il JWT e ricarica l'utente: un token non scaduto non basta se nel frattempo
 * l'ateneo è stato revocato o il wallet è cambiato (§5.1).
 * @param {string | undefined} token
 */
export async function utenteDaToken(token) {
  let contenuto;
  try {
    contenuto = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw nonAutenticato();
  }
  const utente = await utenti.trovaPerId(contenuto.sub);
  if (utente?.statoAccreditamento === 'REVOKED') throw enteRevocato();
  if (!utente?.attivo || utente.walletAddress !== contenuto.walletAddress) throw nonAutenticato();
  return utente;
}

/** Risposta di GET /auth/me. "denominazioneUfficiale" esiste solo per gli atenei. */
export function profilo({ id, ruolo, walletAddress, denominazioneUfficiale }) {
  return { id, ruolo, walletAddress, ...(ruolo === 'ISSUER' && { denominazioneUfficiale }) };
}
