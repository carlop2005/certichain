import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { after, before, test } from 'node:test';
import { creaApp } from '../src/app.js';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const utenti = [{ codiceFiscale: 'RSSMRA00A01H703X', nome: 'Mario', cognome: 'Rossi' }];
const RITORNO = 'http://localhost:5173/registrazione';
let server;
let base;

before(async () => {
  server = creaApp({ utenti, chiavePrivata: privateKey.export({ type: 'pkcs8', format: 'pem' }), urlFrontend: 'http://localhost:5173' });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}/authorize`;
});
after(() => server.close());

const apri = (redirect_uri, state = 'abc') => fetch(`${base}?${new URLSearchParams({ redirect_uri, state })}`);
const scegli = (campi) =>
  fetch(base, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ redirect_uri: RITORNO, state: 'abc', utente: '0', ...campi }) });

test('la pagina dichiara di essere una simulazione', async () => {
  const testo = await (await apri(RITORNO)).text();
  assert.match(testo, /SIMULAZIONE — non è SPID/);
  assert.match(testo, /Mario Rossi/);
});

test("l'asserzione torna nel frammento ed è verificabile con la chiave pubblica", async () => {
  const risposta = await scegli();
  assert.equal(risposta.status, 303);
  const url = new URL(risposta.headers.get('location'));
  assert.equal(url.origin + url.pathname + url.search, RITORNO);
  const frammento = new URLSearchParams(url.hash.slice(1));
  assert.equal(frammento.get('state'), 'abc');

  const [testa, corpo, firma] = frammento.get('asserzione').split('.');
  assert.ok(verify('sha256', Buffer.from(`${testa}.${corpo}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(firma, 'base64url')));
  const dati = JSON.parse(Buffer.from(corpo, 'base64url'));
  assert.equal(dati.codiceFiscale, 'RSSMRA00A01H703X');
  assert.equal(dati.exp - dati.iat, 900);
});

test('siti estranei, state mancante e studenti inesistenti vengono rifiutati', async () => {
  assert.equal((await apri('https://sito-estraneo.example/')).status, 400);
  assert.equal((await apri(RITORNO, '')).status, 400);
  assert.equal((await scegli({ utente: '99' })).status, 400);
  assert.equal((await scegli({ redirect_uri: 'https://sito-estraneo.example/' })).status, 400);
});

test('lo state non può inserire codice nella pagina', async () => {
  assert.doesNotMatch(await (await apri(RITORNO, '"><script>alert(1)</script>')).text(), /<script>/);
});
