// SOLO SVILUPPO: sostituisce il container spid-mock finché non è pronto (§1.3).
// Uso: node scripts/asserzione-prova.js <codice fiscale> <nome> <cognome>
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';

const cartellaPredefinita = path.resolve(import.meta.dirname, '../.prova');

/** Coppia di chiavi ES256: al Backend serve solo spid_public.pem. */
export function creaChiaviSpid(cartella) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  mkdirSync(cartella, { recursive: true });
  writeFileSync(path.join(cartella, 'spid_private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(path.join(cartella, 'spid_public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
}

/** Asserzione firmata, valida 15 minuti, con gli stessi campi di spid-mock. */
export function creaAsserzione(identita, { cartella = cartellaPredefinita, ...opzioni } = {}) {
  return jwt.sign({ livello: 'SpidL2', ...identita }, readFileSync(path.join(cartella, 'spid_private.pem')), {
    algorithm: 'ES256',
    issuer: 'certichain-spid-mock',
    audience: 'certichain-backend',
    jwtid: randomUUID(),
    expiresIn: '15m',
    ...opzioni,
  });
}

if (import.meta.main) {
  const [codiceFiscale, nome, cognome] = process.argv.slice(2);
  if (!cognome) {
    console.error('Uso: node scripts/asserzione-prova.js <codice fiscale> <nome> <cognome>');
    process.exit(1);
  }
  console.log(creaAsserzione({ codiceFiscale, nome, cognome }));
}
