// Sessione dell'utente. Sta in sessionStorage, non in localStorage: si cancella chiudendo la scheda (§6.7, regola 5).
const CHIAVE = 'certichain.sessione';
const RUOLI = ['GARANTE', 'ISSUER', 'TITOLARE'];
export const EVENTO_SCADUTA = 'certichain:sessione-scaduta';

/** @returns {{ token: string, utente: { id: string, ruolo: string, walletAddress: string, denominazioneUfficiale?: string } } | null} */
export function leggiSessione() {
  try {
    const sessione = JSON.parse(sessionStorage.getItem(CHIAVE));
    const valida = RUOLI.includes(sessione?.utente?.ruolo) && scadenzaToken(sessione.token) > Date.now();
    if (valida) return sessione;
  } catch {
    // contenuto rovinato: si tratta come assente
  }
  sessionStorage.removeItem(CHIAVE);
  return null;
}

export const salvaSessione = (sessione) => sessionStorage.setItem(CHIAVE, JSON.stringify(sessione));
export const cancellaSessione = () => sessionStorage.removeItem(CHIAVE);

/** Avvisa AuthContext che il Backend non accetta più il token. */
export function segnalaScaduta(messaggio) {
  cancellaSessione();
  window.dispatchEvent(new CustomEvent(EVENTO_SCADUTA, { detail: messaggio }));
}

/** Contenuto di un JWT, SENZA verificarne la firma: serve solo alla grafica, i controlli veri li fa il Backend. */
export function leggiJwt(token) {
  const base64 = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
  const byte = Uint8Array.from(atob(base64), (carattere) => carattere.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(byte));
}

const scadenzaToken = (token) => leggiJwt(token).exp * 1000;
