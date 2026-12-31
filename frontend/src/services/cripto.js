// Crittografia nel browser con Web Crypto (§6.2, §6.3). Nessun dato lascia il computer dell'utente.

/** Web Crypto esiste solo su https:// o localhost (§6.7, regola 8). */
export const criptoDisponibile = () => Boolean(globalThis.crypto?.subtle);

const inEsadecimale = (byte) => Array.from(byte, (b) => b.toString(16).padStart(2, '0')).join('');
const daEsadecimale = (testo) => Uint8Array.from(testo.slice(2).match(/../g), (coppia) => parseInt(coppia, 16));

export function daBase64(testo) {
  const binario = atob(testo);
  const byte = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i += 1) byte[i] = binario.charCodeAt(i);
  return byte;
}

/**
 * Impronta di D-02: SHA-256( byte del PDF ‖ 32 byte grezzi del Salt ).
 * @param {Uint8Array} pdf
 * @param {string} salt "0x" + 64 esadecimali
 */
export async function calcolaSaltedHash(pdf, salt) {
  const tutto = new Uint8Array(pdf.length + 32);
  tutto.set(pdf);
  tutto.set(daEsadecimale(salt), pdf.length);
  return `0x${inEsadecimale(new Uint8Array(await crypto.subtle.digest('SHA-256', tutto)))}`;
}

/**
 * Apre un PDF cifrato AES-256-GCM nel formato IV (12 byte) ‖ testo cifrato ‖ tag (16 byte).
 * La chiave resta solo in memoria e non è esportabile.
 */
export async function decifraPdf(cifrato, chiave) {
  const importata = await crypto.subtle.importKey('raw', chiave, 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: cifrato.subarray(0, 12) }, importata, cifrato.subarray(12)));
}

/** 32 byte casuali, "0x" + 64 esadecimali: propostaId di UC-02 (D-13). */
export const idCasuale = () => `0x${inEsadecimale(crypto.getRandomValues(new Uint8Array(32)))}`;

/** Codice sfida di UC-08 e UC-10: 32 esadecimali senza "0x". */
export const nonceCasuale = () => inEsadecimale(crypto.getRandomValues(new Uint8Array(16)));

export const FORMATO_ID = /^0x[0-9a-f]{64}$/;
export const FORMATO_NONCE = /^[0-9a-f]{32}$/;
