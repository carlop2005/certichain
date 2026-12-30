// UC-11
import { Wallet } from 'ethers';
import jwt from 'jsonwebtoken';
import { expect, test } from 'vitest';
import { query } from '../src/db/pool.js';
import { MARIO, api, asserzione, basso, creaAteneo, creaStudente, preparaAmbiente, provaPossesso } from './aiuti.js';

preparaAmbiente();

async function associa(wallet, { asserzioneSpid = asserzione(), emessoIl, operazione = 'REGISTRAZIONE', ...opzioni } = {}) {
  const prova = await provaPossesso(operazione, wallet, jwt.decode(asserzioneSpid).jti, emessoIl);
  const corpo = { asserzioneSpid, walletAddress: wallet.address, emessoIl: prova.emessoIl, firmaPossesso: prova.firma };
  return api('POST', '/registration/associate-wallet', { corpo, ...opzioni });
}

test('verify-identity non consuma l’asserzione, associate-wallet sì', async () => {
  const asserzioneSpid = asserzione();
  const verifica = () => api('POST', '/registration/verify-identity', { corpo: { asserzioneSpid } });
  expect(await verifica()).toEqual({ identitaVerificata: true, nome: 'Mario', cognome: 'Rossi' });
  await verifica();

  const wallet = Wallet.createRandom();
  const creato = await associa(wallet, { asserzioneSpid, atteso: 201 });
  expect(creato).toEqual({ titolareId: expect.any(String), walletAddress: basso(wallet), ruolo: 'TITOLARE' });
  await associa(Wallet.createRandom(), { asserzioneSpid, atteso: 401, codice: 'ASSERZIONE_NON_VALIDA' });

  const { rows } = await query("SELECT encode(nome, 'escape') || encode(codice_fiscale, 'escape') AS grezzo FROM titolare");
  expect(rows[0].grezzo).not.toMatch(/Mario|RSSMRA/);
});

test('409 PROFILO_ESISTENTE e WALLET_GIA_IN_USO', async () => {
  const { wallet } = await creaStudente();
  await api('POST', '/registration/verify-identity', { corpo: { asserzioneSpid: asserzione() }, atteso: 409, codice: 'PROFILO_ESISTENTE' });
  await associa(Wallet.createRandom(), { atteso: 409, codice: 'PROFILO_ESISTENTE' });
  const altro = asserzione({ ...MARIO, codiceFiscale: 'VRDLGU00A01H703X' });
  await associa(wallet, { asserzioneSpid: altro, atteso: 409, codice: 'WALLET_GIA_IN_USO' });
  await associa((await creaAteneo()).wallet, { asserzioneSpid: altro, atteso: 409, codice: 'WALLET_GIA_IN_USO' });
});

test('due registrazioni contemporanee: ne riesce una sola', async () => {
  const wallet = Wallet.createRandom();
  const persone = ['A', 'B', 'C'].map((lettera) => asserzione({ ...MARIO, codiceFiscale: `RSSMRA00A01H703${lettera}` }));
  const esiti = await Promise.allSettled(persone.map((asserzioneSpid) => associa(wallet, { asserzioneSpid, atteso: 201 })));
  expect(esiti.filter((e) => e.status === 'fulfilled')).toHaveLength(1);
});

test('400 FIRMA_NON_VALIDA: firma vecchia, futura o per un’altra operazione', async () => {
  const errore = { atteso: 400, codice: 'FIRMA_NON_VALIDA' };
  const tra = (minuti) => new Date(Date.now() + minuti * 60_000).toISOString();
  await associa(Wallet.createRandom(), { emessoIl: tra(-11), ...errore });
  await associa(Wallet.createRandom(), { emessoIl: tra(5), ...errore });
  await associa(Wallet.createRandom(), { operazione: 'RECOVERY', ...errore });
});

test('401 ASSERZIONE_NON_VALIDA: scaduta, livello basso, altro destinatario, alterata', async () => {
  for (const asserzioneSpid of [
    asserzione(MARIO, { expiresIn: -1 }),
    asserzione({ ...MARIO, livello: 'SpidL1' }),
    asserzione(MARIO, { audience: 'altro' }),
    `${asserzione().slice(0, -6)}AAAAAA`,
    'non-un-jwt',
  ]) {
    await api('POST', '/registration/verify-identity', { corpo: { asserzioneSpid }, atteso: 401, codice: 'ASSERZIONE_NON_VALIDA' });
  }
});
