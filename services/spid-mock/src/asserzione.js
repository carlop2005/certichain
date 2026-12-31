// Asserzione SPID simulata: JWT firmato ES256, valido 15 minuti (§1.3, punto 4).
import { randomUUID, sign } from 'node:crypto';

const DURATA_S = 15 * 60;
const base64url = (oggetto) => Buffer.from(JSON.stringify(oggetto)).toString('base64url');

/**
 * @param {{ codiceFiscale: string, nome: string, cognome: string }} utente
 * @param {string | Buffer} chiavePrivata chiave EC P-256 in formato PEM
 */
export function creaAsserzione({ codiceFiscale, nome, cognome }, chiavePrivata) {
  const adesso = Math.floor(Date.now() / 1000);
  const contenuto = {
    iss: 'certichain-spid-mock',
    aud: 'certichain-backend',
    jti: randomUUID(), // rende l'asserzione monouso
    codiceFiscale,
    nome,
    cognome,
    livello: 'SpidL2',
    iat: adesso,
    exp: adesso + DURATA_S,
  };
  const daFirmare = `${base64url({ alg: 'ES256', typ: 'JWT' })}.${base64url(contenuto)}`;
  // Nei JWT la firma è in formato "ieee-p1363" (r ‖ s), non in DER.
  const firma = sign('sha256', Buffer.from(daFirmare), { key: chiavePrivata, dsaEncoding: 'ieee-p1363' });
  return `${daFirmare}.${firma.toString('base64url')}`;
}
