// Unico file che chiama il Backend (§5). Nomi e formati sono quelli di ARCHITETTURA.md: non modificarli da soli.
import { API_URL } from '../config.js';
import { ErroreBackend } from './errori.js';
import { leggiSessione, segnalaScaduta } from './sessione.js';

const TIMEOUT_MS = 60_000; // l'emissione cifra e replica il PDF su due nodi: può richiedere qualche secondo

/**
 * @param {'GET' | 'POST'} metodo
 * @param {string} percorso
 * @param {object | FormData} [corpo]
 */
async function chiama(metodo, percorso, corpo) {
  const token = leggiSessione()?.token;
  const modulo = corpo instanceof FormData;
  let risposta;
  try {
    risposta = await fetch(API_URL + percorso, {
      method: metodo,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(corpo && !modulo && { 'Content-Type': 'application/json' }),
      },
      body: modulo ? corpo : corpo && JSON.stringify(corpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ErroreBackend({ codice: 'RETE', messaggio: 'Il server di CertiChain non risponde. Controlla la connessione e riprova.' });
  }

  const json = await risposta.json().catch(() => null);
  if (risposta.ok && json) return json;
  const errore = new ErroreBackend({
    codice: 'ERRORE_INTERNO',
    messaggio: 'Il server ha risposto in modo inatteso.',
    ...json?.errore,
    stato: risposta.status,
  });
  if (token && ['NON_AUTENTICATO', 'ENTE_REVOCATO'].includes(errore.codice)) segnalaScaduta(errore.message);
  throw errore;
}

const get = (percorso) => chiama('GET', percorso);
const post = (percorso, corpo = {}) => chiama('POST', percorso, corpo);
const elenco = async (percorso) => (await get(percorso)).elementi;

// ---- UC-12: accesso (§5.2) ----
export const richiediNonce = (walletAddress) => post('/auth/nonce', { walletAddress });
export const login = (walletAddress, signature) => post('/auth/login', { walletAddress, signature });
export const profilo = () => get('/auth/me');

// ---- UC-11: registrazione (§5.3) ----
export const verificaIdentita = (asserzioneSpid) => post('/registration/verify-identity', { asserzioneSpid });
export const associaWallet = (dati) => post('/registration/associate-wallet', dati);

// ---- UC-01, UC-02 e azioni del Consorzio (§5.4, §5.5) ----
export const richiediAccreditamento = (dati) => post('/accreditation', dati);
export const elencaEnti = (stato) => elenco(`/issuers?stato=${stato}`);
export const proponiRevoca = (dati) => post('/revocation', dati);
export const riapriAzione = (dati) => post('/consortium-actions', dati);
/** "rotta" è /accreditation, /revocation oppure /consortium-actions: si comportano allo stesso modo. */
export const elencaProposte = (rotta) => elenco(rotta);
export const votaProposta = (rotta, propostaId, dati) => post(`${rotta}/${propostaId}/vote`, dati);
export const rieseguiProposta = (rotta, propostaId) => post(`${rotta}/${propostaId}/execute`);

// ---- UC-03, UC-04 e UC-07: certificati (§5.6) ----
export const cercaStudente = (codiceFiscale) => get(`/students?cf=${encodeURIComponent(codiceFiscale)}`);
export const elencaCertificati = () => elenco('/certificates');
export const leggiCertificato = (id) => get(`/certificates/${id}`);
export const elencaAudit = (id) => elenco(`/certificates/${id}/audit`);
export const scaricaCertificato = (id) => get(`/certificates/${id}/download`);

export function preparaEmissione({ pdf, ...campi }) {
  const modulo = new FormData();
  for (const [nome, valore] of Object.entries(campi)) if (valore) modulo.append(nome, valore);
  modulo.append('pdf', pdf);
  return post('/certificates/prepare', modulo);
}
export const registraTxEmissione = (id, txHash) => post(`/certificates/${id}/tx`, { txHash });
export const annullaEmissione = (id, causa) => post(`/certificates/${id}/rollback`, { causa });

export const avviaRevoca = (id, dati) => post(`/certificates/${id}/revoke`, dati);
export const registraTxRevoca = (id, txHash) => post(`/certificates/${id}/revoke/tx`, { txHash });
export const annullaRevoca = (id, causa) => post(`/certificates/${id}/revoke/rollback`, { causa });

// ---- UC-05: recupero del wallet (§5.7) ----
export const apriRecovery = (dati) => post('/recovery', dati);
export const statoRecovery = (asserzioneSpid) => post('/recovery/status', { asserzioneSpid });
export const elencaRecovery = () => elenco('/recovery');
export const approvaRecovery = (id, operatoreId) => post(`/recovery/${id}/approve`, { operatoreId });
export const registraTxRecovery = (id, certificateId, txHash) => post(`/recovery/${id}/certificates/${certificateId}/tx`, { txHash });
export const annullaTxRecovery = (id, certificateId, causa) => post(`/recovery/${id}/certificates/${certificateId}/failure`, { causa });

// ---- UC-06: diritto all'oblio (§5.8) ----
export const apriGdpr = (dati) => post('/gdpr', dati);
export const elencaGdpr = () => elenco('/gdpr');
export const approvaGdpr = (id, operatoreId) => post(`/gdpr/${id}/approve`, { operatoreId });
export const rifiutaGdpr = (id, dati) => post(`/gdpr/${id}/reject`, dati);
export const registraTxGdpr = (id, txHash) => post(`/gdpr/${id}/tx`, { txHash });
export const annullaTxGdpr = (id, causa) => post(`/gdpr/${id}/failure`, { causa });
