// Accesso con SPID/CIE SIMULATO (§1.3): si va sul provider e si torna con "#asserzione=<JWT>&state=<valore>".
import { SPID_URL } from '../config.js';
import { nonceCasuale } from './cripto.js';
import { leggiJwt } from './sessione.js';

const CHIAVE = 'certichain.spid';
const MARGINE_MS = 30_000;
let ricevuta = null; // l'asserzione resta solo in memoria: ricaricando la pagina si ripete l'accesso

/**
 * Porta il browser alla pagina SPID simulata, con ritorno alla pagina attuale.
 * @param {object} [contesto] scelte già fatte dall'utente, da ritrovare al ritorno
 */
export function vaiASpid(contesto = {}) {
  const state = nonceCasuale();
  sessionStorage.setItem(CHIAVE, JSON.stringify({ state, contesto }));
  const ritorno = window.location.origin + window.location.pathname;
  window.location.assign(`${SPID_URL}/authorize?${new URLSearchParams({ redirect_uri: ritorno, state })}`);
}

/**
 * Da chiamare all'apertura della pagina. Se si torna da SPID salva l'identità in memoria e ripulisce l'indirizzo.
 * @returns {{ asserzione: string, jti: string, nome: string, cognome: string, contesto: object } | { errore: string } | null}
 */
export function identitaSpid() {
  const parametri = new URLSearchParams(window.location.hash.slice(1));
  const asserzione = parametri.get('asserzione');
  if (asserzione) {
    const atteso = JSON.parse(sessionStorage.getItem(CHIAVE));
    sessionStorage.removeItem(CHIAVE);
    // L'asserzione non deve restare nella cronologia del browser.
    window.history.replaceState(window.history.state, '', window.location.pathname);
    // "state" diverso: la risposta non appartiene a una richiesta partita da questa scheda.
    if (!atteso || atteso.state !== parametri.get('state')) return { errore: 'L’accesso SPID/CIE non è valido: ripetilo.' };
    const { jti, nome, cognome, exp } = leggiJwt(asserzione);
    ricevuta = { asserzione, jti, nome, cognome, contesto: atteso.contesto, scade: exp * 1000, pagina: window.location.pathname };
  }
  if (!ricevuta || ricevuta.pagina !== window.location.pathname) return null;
  if (Date.now() > ricevuta.scade - MARGINE_MS) {
    ricevuta = null;
    return { errore: 'Sono passati 15 minuti: ripeti l’accesso SPID/CIE.' };
  }
  return ricevuta;
}

/** Dopo l'uso: ogni asserzione vale per una sola operazione. */
export function dimenticaIdentita() {
  ricevuta = null;
}
