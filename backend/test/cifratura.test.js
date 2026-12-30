import { afterAll, expect, test } from 'vitest';
import { env } from '../src/config/env.js';
import { cifra, decifra, hmacCodiceFiscale } from '../src/db/cifratura.js';
import { chiudiPool, inTransazione, query } from '../src/db/pool.js';

afterAll(chiudiPool);

test('cifra in AES-256 e decifra lo stesso testo', async () => {
  const { rows } = await query(`SELECT ${cifra('$1', '$2')} AS cifrato`, ['Nicolò', env.PGCRYPTO_KEY]);
  const { cifrato } = rows[0];
  // Formato OpenPGP: il quarto byte è l'algoritmo. 9 = AES-256, 7 = AES-128.
  expect(cifrato[3]).toBe(9);

  const esito = await query(`SELECT ${decifra('$1::bytea', '$2')} AS chiaro`, [cifrato, env.PGCRYPTO_KEY]);
  expect(esito.rows[0].chiaro).toBe('Nicolò');
});

test("l'indice cieco ignora spazi e maiuscole", async () => {
  const { rows } = await query(
    `SELECT ${hmacCodiceFiscale('$1', '$3')} = ${hmacCodiceFiscale('$2', '$3')} AS uguali`,
    [' rssmra00a01h703x ', 'RSSMRA00A01H703X', env.CF_HMAC_KEY]
  );
  expect(rows[0].uguali).toBe(true);
});

test('inTransazione annulla tutto se il callback fallisce', async () => {
  const wallet = `0x${'ab'.repeat(20)}`;
  await expect(
    inTransazione(async (client) => {
      await client.query("INSERT INTO utente (wallet_address, ruolo) VALUES ($1, 'GARANTE')", [wallet]);
      throw new Error('errore voluto');
    })
  ).rejects.toThrow('errore voluto');
  const { rowCount } = await query('SELECT 1 FROM utente WHERE wallet_address = $1', [wallet]);
  expect(rowCount).toBe(0);
});
