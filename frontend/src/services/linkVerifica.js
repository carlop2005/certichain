// Link contenuto nel QR (§6.2): <PUBLIC_VERIFY_URL>#id=<certificateId>&s=<salt>
import { FORMATO_ID } from './cripto.js';

/**
 * Prende solo "id" e "s" e IGNORA il sito indicato: un QR falso potrebbe puntare altrove.
 * @param {string | undefined} link indirizzo completo oppure il solo frammento "#id=…"
 */
export function leggiLink(link) {
  if (!link?.includes('#')) return null;
  const parametri = new URLSearchParams(link.slice(link.indexOf('#') + 1));
  const id = parametri.get('id')?.toLowerCase() ?? '';
  const salt = parametri.get('s')?.toLowerCase() ?? '';
  if (!FORMATO_ID.test(id)) return null;
  return { id, salt: FORMATO_ID.test(salt) ? salt : '' };
}
