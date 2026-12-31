import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { creaApp } from '../src/app.js';
import { creaArchivio } from '../src/archivio.js';

const TOKEN = 'token-di-prova';
const certificateId = `0x${'11'.repeat(32)}`;
let cartella;
let server;
let base;

before(async () => {
  cartella = await mkdtemp(path.join(tmpdir(), 'kms-'));
  const archivio = creaArchivio({ cartella, chiavePrincipale: randomBytes(32) });
  server = creaApp({ archivio, token: TOKEN });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const chiama = (metodo, percorso, corpo, token = TOKEN) =>
  fetch(base + percorso, { method: metodo, headers: { Authorization: `Bearer ${token}` }, body: corpo && JSON.stringify(corpo) });
const crea = async () => (await (await chiama('POST', '/keys', { certificateId })).json()).keyId;

test('una chiave si crea, si legge uguale e si distrugge', async () => {
  const keyId = await crea();
  const { chiave } = await (await chiama('GET', `/keys/${keyId}`)).json();
  assert.equal(Buffer.from(chiave, 'base64').length, 32);
  assert.equal((await (await chiama('GET', `/keys/${keyId}`)).json()).chiave, chiave);

  assert.equal((await chiama('DELETE', `/keys/${keyId}`)).status, 204);
  assert.equal((await chiama('GET', `/keys/${keyId}`)).status, 404);
  assert.equal((await chiama('DELETE', `/keys/${keyId}`)).status, 204, 'distruggere due volte non è un errore');
  assert.ok(!(await readdir(cartella)).some((nome) => nome.startsWith(keyId)));
});

test('sul disco la chiave è cifrata', async () => {
  const keyId = await crea();
  const { chiave } = await (await chiama('GET', `/keys/${keyId}`)).json();
  const file = await readFile(path.join(cartella, `${keyId}.key`));
  assert.equal(file.includes(Buffer.from(chiave, 'base64')), false);
});

test('un file scambiato con un altro id non si apre', async () => {
  const [uno, due] = [await crea(), await crea()];
  await rename(path.join(cartella, `${uno}.key`), path.join(cartella, `${due}.key`));
  assert.equal((await chiama('GET', `/keys/${due}`)).status, 500);
});

test('token sbagliato, id non validi e dati errati vengono rifiutati', async () => {
  assert.equal((await chiama('POST', '/keys', { certificateId }, 'altro')).status, 401);
  assert.equal((await chiama('GET', '/keys/..%2F..%2Fetc%2Fpasswd')).status, 404);
  assert.equal((await chiama('POST', '/keys', { certificateId: 'CERT-1' })).status, 400);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});
