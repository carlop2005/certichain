import { Wallet } from 'ethers';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { creaApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { chiudiPool, query } from '../src/db/pool.js';

let app;
let wallet;

beforeEach(async () => {
  await query('TRUNCATE utente CASCADE');
  app = creaApp(); // app nuova = contatori del limite di richieste azzerati
  wallet = Wallet.createRandom();
});
afterAll(chiudiPool);

const indirizzo = () => wallet.address.toLowerCase();

async function creaUtente(ruolo, statoEnte = 'ISSUER') {
  const attivo = ruolo !== 'ISSUER' || statoEnte === 'ISSUER';
  const { rows } = await query('INSERT INTO utente (wallet_address, ruolo, attivo) VALUES ($1, $2, $3) RETURNING id', [
    indirizzo(),
    ruolo,
    attivo,
  ]);
  if (ruolo === 'ISSUER') {
    await query(
      `INSERT INTO ente_emittente (id, denominazione_ufficiale, codice_ateneo, contatto_istituzionale, stato_accreditamento)
       VALUES ($1, 'Università di prova', 'PROVA', 'a@pec.esempio.it', $2)`,
      [rows[0].id, statoEnte]
    );
  }
  return rows[0].id;
}

const revocaEnte = async (id) => {
  await query("UPDATE ente_emittente SET stato_accreditamento = 'REVOKED' WHERE id = $1", [id]);
  await query('UPDATE utente SET attivo = false WHERE id = $1', [id]);
};
const chiediNonce = (walletAddress = wallet.address) => request(app).post('/api/auth/nonce').send({ walletAddress });
const invia = (signature) => request(app).post('/api/auth/login').send({ walletAddress: wallet.address, signature });
const leggiProfilo = (token) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

async function accedi() {
  const { body } = await chiediNonce();
  return invia(await wallet.signMessage(body.messaggio));
}

function attesoErrore(risposta, stato, codice) {
  expect(risposta.status).toBe(stato);
  expect(risposta.body).toEqual({
    errore: { codice, messaggio: expect.any(String), dettagli: expect.any(Array), requestId: expect.any(String) },
  });
}

describe('POST /auth/nonce', () => {
  test('restituisce il messaggio EIP-4361 completo', async () => {
    await creaUtente('GARANTE');
    const { status, body } = await chiediNonce();
    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual(['messaggio', 'nonceScadenza']);
    const emesso = new Date(new Date(body.nonceScadenza).getTime() - 300_000).toISOString();
    const nonce = /Nonce: ([0-9a-f]{32})\n/.exec(body.messaggio)[1];
    expect(body.messaggio).toBe(
      [
        'localhost:5173 wants you to sign in with your Ethereum account:',
        wallet.address,
        '',
        'Accesso a CertiChain',
        '',
        'URI: http://localhost:5173',
        'Version: 1',
        'Chain ID: 31337',
        `Nonce: ${nonce}`,
        `Issued At: ${emesso}`,
        `Expiration Time: ${body.nonceScadenza}`,
      ].join('\n')
    );
  });

  test('richieste contemporanee e successive ricevono lo stesso nonce', async () => {
    await creaUtente('GARANTE');
    const risposte = await Promise.all([chiediNonce(), chiediNonce(indirizzo()), chiediNonce()]);
    risposte.push(await chiediNonce());
    expect(new Set(risposte.map((r) => r.body.messaggio)).size).toBe(1);
    expect(risposte[0].status).toBe(200);
  });

  test('un nonce scaduto viene sostituito', async () => {
    await creaUtente('GARANTE');
    const prima = await chiediNonce();
    await query("UPDATE utente SET nonce_scadenza = now() - interval '1 second'");
    const dopo = await chiediNonce();
    expect(dopo.status).toBe(200);
    expect(dopo.body.messaggio).not.toBe(prima.body.messaggio);
  });

  test('401 WALLET_NON_CENSITO', async () => attesoErrore(await chiediNonce(), 401, 'WALLET_NON_CENSITO'));

  test.each([
    ['PENDING', 'ENTE_NON_ATTIVO'],
    ['REVOKED', 'ENTE_REVOCATO'],
  ])('403 per un ateneo %s', async (stato, codice) => {
    await creaUtente('ISSUER', stato);
    attesoErrore(await chiediNonce(), 403, codice);
  });

  test('400 VALIDAZIONE con indirizzo errato, checksum errato, body assente o JSON rotto', async () => {
    const errato = await chiediNonce('0x123');
    attesoErrore(errato, 400, 'VALIDAZIONE');
    expect(errato.body.errore.dettagli).toEqual([{ campo: 'walletAddress', problema: 'indirizzo Ethereum non valido' }]);

    attesoErrore(await chiediNonce('0x3c44CdDdB6a900fa2b585dd299e03d12FA4293BC'), 400, 'VALIDAZIONE');
    attesoErrore(await request(app).post('/api/auth/nonce'), 400, 'VALIDAZIONE');
    const rotto = request(app).post('/api/auth/nonce').set('Content-Type', 'application/json').send('{"wallet');
    attesoErrore(await rotto, 400, 'VALIDAZIONE');
  });
});

describe('POST /auth/login', () => {
  test.each(['GARANTE', 'ISSUER', 'TITOLARE'])('accesso con ruolo %s', async (ruolo) => {
    const id = await creaUtente(ruolo);
    const { status, body } = await accedi();
    expect(status).toBe(200);
    expect(body).toEqual({ token: expect.any(String), utente: { id, ruolo, walletAddress: indirizzo() } });

    const contenuto = jwt.verify(body.token, env.JWT_SECRET);
    expect(contenuto).toMatchObject({ sub: id, ruolo, walletAddress: indirizzo() });
    expect(contenuto.exp - contenuto.iat).toBe(7200);
  });

  test('lo stesso nonce non vale due volte, nemmeno in contemporanea', async () => {
    await creaUtente('GARANTE');
    const { body } = await chiediNonce();
    const firma = await wallet.signMessage(body.messaggio);
    const esiti = await Promise.all([invia(firma), invia(firma), invia(firma)]);
    expect(esiti.map((r) => r.status).sort()).toEqual([200, 401, 401]);
    attesoErrore(await invia(firma), 401, 'AUTENTICAZIONE_FALLITA');
  });

  test('una firma sbagliata è respinta ma non annulla il nonce', async () => {
    await creaUtente('GARANTE');
    const { body } = await chiediNonce();
    attesoErrore(await invia(await Wallet.createRandom().signMessage(body.messaggio)), 401, 'AUTENTICAZIONE_FALLITA');
    attesoErrore(await invia(`0x${'ff'.repeat(65)}`), 401, 'AUTENTICAZIONE_FALLITA');
    expect((await invia(await wallet.signMessage(body.messaggio))).status).toBe(200);
  });

  test('401 con nonce scaduto', async () => {
    await creaUtente('GARANTE');
    await chiediNonce();
    // Si firma proprio il messaggio con la scadenza passata: così fallisce solo il controllo del tempo.
    await query("UPDATE utente SET nonce_scadenza = date_trunc('milliseconds', now()) - interval '1 second'");
    const { rows } = await query('SELECT nonce_auth, nonce_scadenza FROM utente');
    const { costruisciMessaggioAccesso } = await import('../src/utils/messaggi.js');
    const messaggio = costruisciMessaggioAccesso({
      walletAddress: indirizzo(),
      nonce: rows[0].nonce_auth,
      nonceScadenza: rows[0].nonce_scadenza,
    });
    attesoErrore(await invia(await wallet.signMessage(messaggio)), 401, 'AUTENTICAZIONE_FALLITA');
  });

  test('401 per un wallet sconosciuto o senza nonce', async () => {
    const firma = await wallet.signMessage('qualsiasi');
    attesoErrore(await invia(firma), 401, 'AUTENTICAZIONE_FALLITA');
    await creaUtente('GARANTE');
    attesoErrore(await invia(firma), 401, 'AUTENTICAZIONE_FALLITA');
  });

  test("403 se l'ateneo è revocato dopo aver chiesto il nonce", async () => {
    const id = await creaUtente('ISSUER');
    const { body } = await chiediNonce();
    await revocaEnte(id);
    attesoErrore(await invia(await wallet.signMessage(body.messaggio)), 403, 'ENTE_REVOCATO');
  });
});

describe('GET /auth/me', () => {
  test('un ateneo vede la propria denominazione', async () => {
    const id = await creaUtente('ISSUER');
    const { body } = await accedi();
    const risposta = await leggiProfilo(body.token);
    expect(risposta.status).toBe(200);
    expect(risposta.body).toEqual({
      id,
      ruolo: 'ISSUER',
      walletAddress: indirizzo(),
      denominazioneUfficiale: 'Università di prova',
    });
  });

  test('401 senza token, con token alterato, scaduto o senza firma', async () => {
    const id = await creaUtente('GARANTE');
    const contenuto = { sub: id, ruolo: 'GARANTE', walletAddress: indirizzo() };
    attesoErrore(await request(app).get('/api/auth/me'), 401, 'NON_AUTENTICATO');
    for (const token of [
      jwt.sign(contenuto, 'altro-segreto'),
      jwt.sign(contenuto, env.JWT_SECRET, { expiresIn: -1 }),
      jwt.sign(contenuto, null, { algorithm: 'none' }),
    ]) {
      attesoErrore(await leggiProfilo(token), 401, 'NON_AUTENTICATO');
    }
  });

  test('un token ancora valido smette di funzionare se cambia il wallet o se l’ateneo è revocato', async () => {
    const id = await creaUtente('ISSUER');
    const { body } = await accedi();
    await query('UPDATE utente SET wallet_address = $1', [`0x${'ab'.repeat(20)}`]);
    attesoErrore(await leggiProfilo(body.token), 401, 'NON_AUTENTICATO');
    await query('UPDATE utente SET wallet_address = $1', [indirizzo()]);
    expect((await leggiProfilo(body.token)).status).toBe(200);
    await revocaEnte(id);
    attesoErrore(await leggiProfilo(body.token), 403, 'ENTE_REVOCATO');
  });
});

describe('regole generali', () => {
  test('404 NON_TROVATO su una rotta inesistente', async () =>
    attesoErrore(await request(app).get('/api/non-esiste'), 404, 'NON_TROVATO'));

  test('429 TROPPE_RICHIESTE dopo 10 richieste al minuto su /auth', async () => {
    for (let i = 0; i < 10; i += 1) expect((await chiediNonce()).status).toBe(401);
    attesoErrore(await chiediNonce(), 429, 'TROPPE_RICHIESTE');
  });

  test('CORS ammette solo il Frontend', async () => {
    const { headers } = await request(app).get('/api/auth/me').set('Origin', 'https://altro-sito.it');
    expect(headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });
});
