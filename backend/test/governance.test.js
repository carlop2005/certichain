// UC-01 e UC-02, relayer (J5), scadenze (J4)
import { readdir } from 'node:fs/promises';
import { Wallet } from 'ethers';
import { expect, test } from 'vitest';
import { env } from '../src/config/env.js';
import { query } from '../src/db/pool.js';
import { proposteScadute } from '../src/jobs/proposteScadute.js';
import { leggiEventi } from '../src/jobs/lettoreEventi.js';
import { inviaTutte } from '../src/services/relayerService.js';
import {
  GARANTI, ambiente, api, approvaEdEsegui, attendiInvio, basso, creaAteneo, creaStudente, firmaProposta, preparaAmbiente,
  proponiRevoca, provaPossesso, revocaAteneo, tokenGarante, vota,
} from './aiuti.js';

preparaAmbiente();

const pec = async () => (await readdir(env.PEC_OUTBOX_DIR).catch(() => [])).length;

async function richiedi(wallet, { codiceAteneo = 'UNISA', denominazioneUfficiale = 'Università di Salerno', ...opzioni } = {}) {
  const { emessoIl, firma } = await provaPossesso('ACCREDITAMENTO', wallet, codiceAteneo);
  const corpo = { denominazioneUfficiale, codiceAteneo, contattoIstituzionale: 'a@pec.esempio.it', walletAddress: wallet.address, emessoIl, firmaPossesso: firma };
  return api('POST', '/accreditation', { corpo, atteso: 201, ...opzioni });
}

test('UC-01: da richiesta a ISSUER', async () => {
  const wallet = Wallet.createRandom();
  const creata = await richiedi(wallet);
  expect(Object.keys(creata)).toEqual(['propostaId', 'stato', 'dataCreazione', 'dataScadenza']);
  const { propostaId } = creata;
  await api('POST', '/auth/nonce', { corpo: { walletAddress: wallet.address }, atteso: 403, codice: 'ENTE_NON_ATTIVO' });

  expect(await vota('/accreditation', propostaId, 2)).toEqual({ propostaId, stato: 'PENDING', votiFavorevoli: 1, votiContrari: 0, sogliaQuorum: 2 });
  await vota('/accreditation', propostaId, 2, 'APPROVE', { atteso: 409, codice: 'VOTO_GIA_ESPRESSO' });
  const token = await tokenGarante(2);
  const { elementi } = await api('GET', '/accreditation?stato=PENDING', { token });
  expect(elementi).toHaveLength(1);
  expect(elementi[0]).toMatchObject({ votoEspresso: 'APPROVE', numeroGaranti: 3, sogliaQuorum: 2, txHash: null, motivazione: null });

  expect((await vota('/accreditation', propostaId, 0)).stato).toBe('APPROVED');
  await vota('/accreditation', propostaId, 1, 'APPROVE', { atteso: 409, codice: 'PROPOSTA_NON_VOTABILE' });
  await attendiInvio(propostaId);
  await leggiEventi();

  expect(await api('GET', `/accreditation/${propostaId}`, { token })).toMatchObject({ stato: 'EXECUTED', ente: { statoAccreditamento: 'ISSUER' } });
  await api('POST', '/auth/nonce', { corpo: { walletAddress: wallet.address } });
  expect(await pec()).toBe(1);
  await richiedi(wallet, { atteso: 409, codice: 'ENTE_GIA_ACCREDITATO' });
  await richiedi(Wallet.createRandom(), { atteso: 409, codice: 'ENTE_GIA_ACCREDITATO' });
  // La proposta non è visibile dalla rotta delle revoche.
  await api('GET', `/revocation/${propostaId}`, { token, atteso: 404, codice: 'NON_TROVATO' });
});

test('le firme arrivano al contratto ordinate per indirizzo', async () => {
  const { propostaId } = await richiedi(Wallet.createRandom());
  const ordine = [0, 1].sort((a, b) => (basso(GARANTI[a]) < basso(GARANTI[b]) ? 1 : -1)); // si vota al contrario
  for (const indice of ordine) await vota('/accreditation', propostaId, indice);
  await attendiInvio(propostaId);
  const proposta = await api('GET', `/accreditation/${propostaId}`, { token: await tokenGarante() });
  const attese = await Promise.all(ordine.toReversed().map((i) => firmaProposta(GARANTI[i], proposta)));
  expect(ambiente.chain.invii[0].firme).toEqual(attese);
});

test('due voti contrari respingono; l’ateneo può ripresentarsi con dati nuovi', async () => {
  const wallet = Wallet.createRandom();
  const { propostaId } = await richiedi(wallet);
  await richiedi(wallet, { atteso: 409, codice: 'PROPOSTA_GIA_ATTIVA' });
  await richiedi(Wallet.createRandom(), { atteso: 409, codice: 'PROPOSTA_GIA_ATTIVA' }); // stesso codice, altro wallet
  await vota('/accreditation', propostaId, 0, 'REJECT');
  expect((await vota('/accreditation', propostaId, 1, 'REJECT')).stato).toBe('REJECTED');
  expect(await pec()).toBe(1);

  const nuova = await richiedi(wallet, { denominazioneUfficiale: 'Nome corretto' });
  const dettaglio = await api('GET', `/accreditation/${nuova.propostaId}`, { token: await tokenGarante() });
  expect(dettaglio.ente.denominazioneUfficiale).toBe('Nome corretto');
  expect((await query("SELECT 1 FROM utente WHERE ruolo = 'ISSUER'")).rowCount).toBe(1);
});

test('una firma di REJECT non vale come APPROVE, né quella di un altro Garante', async () => {
  const { propostaId } = await richiedi(Wallet.createRandom());
  const token = await tokenGarante(0);
  const proposta = await api('GET', `/accreditation/${propostaId}`, { token });
  const errore = { token, atteso: 400, codice: 'FIRMA_NON_VALIDA' };
  const invia = (firmaEIP712) => api('POST', `/accreditation/${propostaId}/vote`, { corpo: { voto: 'APPROVE', firmaEIP712 }, ...errore });
  await invia(await firmaProposta(GARANTI[0], proposta, false));
  await invia(await firmaProposta(GARANTI[1], proposta, true));
});

test('due voti decisivi simultanei attivano il relayer una volta sola', async () => {
  const { propostaId } = await richiedi(Wallet.createRandom());
  const token = await Promise.all([0, 1, 2].map(tokenGarante));
  const proposta = await api('GET', `/accreditation/${propostaId}`, { token: token[0] });
  const firme = await Promise.all(GARANTI.map((g) => firmaProposta(g, proposta)));
  const esiti = await Promise.allSettled(
    firme.map((firmaEIP712, i) => api('POST', `/accreditation/${propostaId}/vote`, { token: token[i], corpo: { voto: 'APPROVE', firmaEIP712 } }))
  );
  expect(esiti.filter((e) => e.status === 'fulfilled')).toHaveLength(2);
  await attendiInvio(propostaId);
  await inviaTutte();
  await attendiInvio(propostaId, 1);
});

test('accreditamento: wallet in uso, firma errata, codice con virgola, ruolo sbagliato', async () => {
  const studente = await creaStudente();
  await richiedi(studente.wallet, { atteso: 409, codice: 'WALLET_GIA_IN_USO' });
  await richiedi(Wallet.createRandom(), { codiceAteneo: 'A,B', atteso: 400, codice: 'VALIDAZIONE' });
  const { emessoIl, firma } = await provaPossesso('ACCREDITAMENTO', Wallet.createRandom(), 'X');
  const corpo = { denominazioneUfficiale: 'X', codiceAteneo: 'X', contattoIstituzionale: 'a@b.it', walletAddress: studente.wallet.address, emessoIl, firmaPossesso: firma };
  await api('POST', '/accreditation', { corpo, atteso: 400, codice: 'FIRMA_NON_VALIDA' });
  await api('GET', '/accreditation', { token: studente.token, atteso: 403, codice: 'RUOLO_NON_AUTORIZZATO' });
});

test('relayer: 3 tentativi, avviso ai Garanti, poi /execute riparte', async () => {
  const { propostaId } = await richiedi(Wallet.createRandom());
  const token = await tokenGarante();
  await api('POST', `/accreditation/${propostaId}/execute`, { token, atteso: 409, codice: 'PROPOSTA_NON_ESEGUIBILE' });
  ambiente.chain.erroreInvio = 'Gas insufficiente';
  await vota('/accreditation', propostaId, 0);
  await vota('/accreditation', propostaId, 1);
  const leggi = () => api('GET', `/accreditation/${propostaId}`, { token });
  await expect.poll(async () => (await leggi()).tentativiInvio).toBe(1);

  await inviaTutte(); // l'attesa di 30 secondi non è ancora passata
  expect((await leggi()).tentativiInvio).toBe(1);
  for (const tentativi of [2, 3]) {
    await query("UPDATE proposta_governance SET prossimo_tentativo_il = now() - interval '1 second'");
    await inviaTutte();
    expect(await leggi()).toMatchObject({ stato: 'APPROVED', tentativiInvio: tentativi, ultimoErrore: 'Gas insufficiente' });
  }
  expect(await pec()).toBe(3); // uno per Garante
  const { rows } = await query('SELECT prossimo_tentativo_il FROM proposta_governance');
  expect(rows[0].prossimo_tentativo_il).toBeNull();

  ambiente.chain.erroreInvio = null;
  expect(await api('POST', `/accreditation/${propostaId}/execute`, { token })).toEqual({ propostaId, stato: 'APPROVED', tentativiInvio: 0 });
  await attendiInvio(propostaId, 4);
  await leggiEventi();
  expect((await leggi()).stato).toBe('EXECUTED');
});

test('UC-02: revoca con chiavi compromesse', async () => {
  const ateneo = await creaAteneo();
  const { propostaId, ...resto } = await proponiRevoca(ateneo);
  expect(resto).toMatchObject({ stato: 'PENDING', votiFavorevoli: 1, sogliaQuorum: 2 });
  await proponiRevoca(ateneo, { indice: 1, atteso: 409, codice: 'PROPOSTA_GIA_ATTIVA' });
  await approvaResto(propostaId);

  const { elementi } = await api('GET', '/issuers?stato=REVOKED', { token: await tokenGarante() });
  expect(elementi).toEqual([{
    id: ateneo.id, denominazioneUfficiale: 'Università UNISA', codiceAteneo: 'UNISA', walletAddress: basso(ateneo.wallet),
    statoAccreditamento: 'REVOKED', dataCompromissioneChiavi: '2026-01-01T00:00:00.000Z',
  }]);
  await api('GET', '/certificates', { token: ateneo.token, atteso: 403, codice: 'ENTE_REVOCATO' });
  await proponiRevoca(ateneo, { atteso: 409, codice: 'ENTE_NON_ACCREDITATO' });
  await richiedi(ateneo.wallet, { atteso: 409, codice: 'WALLET_REVOCATO' });
  await richiedi(Wallet.createRandom()); // lo stesso ateneo rientra con un wallet nuovo
});

async function approvaResto(propostaId) {
  await vota('/revocation', propostaId, 1);
  await attendiInvio(propostaId);
  await leggiEventi();
}

test('UC-02: controlli su scadenza, causa e data di compromissione', async () => {
  const ateneo = await creaAteneo();
  const prova = (sovrascrivi, codice) => proponiRevoca(ateneo, { sovrascrivi, atteso: 400, codice });
  await prova({ scadenzaFirma: Math.floor(Date.now() / 1000) + 30 * 86400 }, 'SCADENZA_NON_VALIDA');
  await prova({ firmaEIP712: `0x${'11'.repeat(65)}` }, 'FIRMA_NON_VALIDA');
  const firmaEIP712 = `0x${'11'.repeat(65)}`;
  await prova({ dataCompromissione: null, firmaEIP712 }, 'VALIDAZIONE');
  await prova({ dataCompromissione: '2026-01-01T00:00:00.500Z', firmaEIP712 }, 'VALIDAZIONE');
  await prova({ dataCompromissione: '2099-01-01T00:00:00.000Z', firmaEIP712 }, 'VALIDAZIONE');
  await prova({ causa: 'PERDITA_REQUISITI', firmaEIP712 }, 'VALIDAZIONE');
  await proponiRevoca(ateneo, { sovrascrivi: { causa: 'PERDITA_REQUISITI', dataCompromissione: null } });
});

test('J4: chiude le votazioni scadute e dopo altri 30 giorni elimina proposta ed ente', async () => {
  const { propostaId } = await richiedi(Wallet.createRandom());
  await query("UPDATE proposta_governance SET data_scadenza = now() - interval '1 minute'");
  await vota('/accreditation', propostaId, 0, 'APPROVE', { atteso: 409, codice: 'PROPOSTA_NON_VOTABILE' });
  await proposteScadute();
  expect(await pec()).toBe(1);
  expect((await query('SELECT stato FROM proposta_governance')).rows).toEqual([{ stato: 'REJECTED' }]);
  await query("UPDATE proposta_governance SET data_chiusura = now() - interval '31 days'");
  await proposteScadute();
  expect((await query("SELECT 1 FROM utente WHERE ruolo = 'ISSUER'")).rowCount).toBe(0);
});

test('lettore eventi: rileggere tutto da capo non cambia nulla; rete azzerata → errore', async () => {
  const { propostaId } = await richiedi(Wallet.createRandom());
  await approvaEdEsegui('/accreditation', propostaId);
  await query('DELETE FROM sincronizzazione_blockchain');
  await leggiEventi();
  expect(await pec()).toBe(1);
  ambiente.chain.numeroBlocco = 1;
  await expect(leggiEventi()).rejects.toThrow('azzerata');
});

test('la revoca vale una volta sola anche rileggendo gli eventi', async () => {
  const ateneo = await creaAteneo();
  await revocaAteneo(ateneo);
  await query('DELETE FROM sincronizzazione_blockchain');
  await leggiEventi();
  expect((await query('SELECT stato_accreditamento FROM ente_emittente')).rows).toEqual([{ stato_accreditamento: 'REVOKED' }]);
});
