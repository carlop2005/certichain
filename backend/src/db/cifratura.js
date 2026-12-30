// Frammenti SQL di pgcrypto (§3.1). Restituiscono TESTO SQL: valori e chiavi restano parametri della query.
// Esempio: query(`SELECT ${decifra('nome', '$2')} AS nome FROM titolare WHERE id = $1`, [id, env.PGCRYPTO_KEY])

/** Cifra in AES-256. "cipher-algo=aes256" è obbligatorio: senza, pgcrypto usa AES-128. */
export const cifra = (valore, chiave) => `pgp_sym_encrypt(${valore}::text, ${chiave}, 'cipher-algo=aes256')`;

/** Decifra una colonna BYTEA cifrata con cifra(). */
export const decifra = (colonna, chiave) => `pgp_sym_decrypt(${colonna}, ${chiave})`;

/** Indice cieco del codice fiscale (chiave: CF_HMAC_KEY). È l'unico modo per cercare uno studente. */
export const hmacCodiceFiscale = (valore, chiave) => `hmac(upper(trim(${valore})), ${chiave}, 'sha256')`;
