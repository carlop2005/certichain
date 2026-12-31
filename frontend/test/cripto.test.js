import { createCipheriv, randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import { FORMATO_ID, FORMATO_NONCE, daBase64, decifraPdf, idCasuale, nonceCasuale } from '../src/services/cripto.js';
import { messaggioPossesso } from '../src/services/messaggi.js';

/** Cifra come il Backend (§6.3): IV ‖ testo cifrato ‖ tag. */
function cifra(testo, chiave) {
  const iv = randomBytes(12);
  const cifrario = createCipheriv('aes-256-gcm', chiave, iv);
  return Buffer.concat([iv, cifrario.update(testo), cifrario.final(), cifrario.getAuthTag()]);
}
const comeDaApi = (byte) => daBase64(byte.toString('base64'));

test('apre un PDF cifrato dal Backend', async () => {
  const chiave = randomBytes(32);
  const pdf = randomBytes(5000);
  expect(Buffer.from(await decifraPdf(comeDaApi(cifra(pdf, chiave)), comeDaApi(chiave)))).toEqual(pdf);
});

test('rifiuta un file cifrato modificato di un solo bit', async () => {
  const chiave = randomBytes(32);
  const cifrato = cifra(randomBytes(100), chiave);
  cifrato[50] ^= 1;
  await expect(decifraPdf(comeDaApi(cifrato), comeDaApi(chiave))).rejects.toThrow();
});

test('gli identificativi casuali hanno il formato di §6.1', () => {
  expect(idCasuale()).toMatch(FORMATO_ID);
  expect(nonceCasuale()).toMatch(FORMATO_NONCE);
  expect(nonceCasuale()).not.toBe(nonceCasuale());
});

test('messaggio di possesso del wallet (§6.4)', () => {
  const testo = messaggioPossesso({
    operazione: 'REGISTRAZIONE',
    wallet: '0x14dc79964da2c08b23698b3d3cc7ca32193d9955',
    riferimento: 'abc',
    emessoIl: '2026-01-01T10:00:00.000Z',
  });
  expect(testo).toBe(
    'CertiChain - Prova di possesso del wallet\nOperazione: REGISTRAZIONE\nWallet: 0x14dC79964da2C08b23698B3D3cc7Ca32193d9955\n' +
      'Chain ID: 31337\nRiferimento: abc\nEmesso il: 2026-01-01T10:00:00.000Z'
  );
});
