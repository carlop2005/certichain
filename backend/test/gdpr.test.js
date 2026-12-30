// UC-06, compreso il ramo del Consorzio, e J7
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';
import { env } from '../src/config/env.js';
import { query } from '../src/db/pool.js';
import { leggiEventi } from '../src/jobs/lettoreEventi.js';
import { scadenzeGdpr } from '../src/jobs/scadenzeGdpr.js';
import { eseguiRimozioni } from '../src/services/rimozioneService.js';
import {
  ambiente, api, approvaEdEsegui, asserzione, creaAteneo, creaStudente, emetti, prepara, preparaAmbiente, revocaAteneo, tokenGarante, vota,
} from './aiuti.js';

preparaAmbiente();

const TUTTI = { tipo: 'TUTTI' };
const LUIGI = { codiceFiscale: 'VRDLGU00A01H703X', nome: 'Luigi', cognome: 'Verdi' };
const apri = (studente, ambito = TUTTI, { persona, ...opzioni } = {}) =>
  api('POST', '/gdpr', { token: studente.token, corpo: { asserzioneSpid: asserzione(persona), ambito }, atteso: 201, ...opzioni });
const riga = async (id) => (await query('SELECT * FROM certificato WHERE certificate_id = $1', [id])).rows[0];
const operatore = { operatoreId: 'MAT-0042' };

test('cancellazione completa: campi a NULL, chiave e file distrutti, account eliminato', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  const [valido, revocato] = [await emetti(ateneo, studente), await emetti(ateneo, studente)];
  ambiente.chain.revoca(revocato);
  await leggiEventi();
  const { token } = ateneo;

  const { richieste } = await apri(studente);
  expect(richieste).toEqual([{ richiestaId: expect.any(String), enteId: ateneo.id, stato: 'PENDING' }]);
  const [{ richiestaId }] = richieste;
  await apri(studente, TUTTI, { atteso: 409, codice: 'RICHIESTA_GIA_ATTIVA' });
  await prepara(ateneo, studente, { atteso: 409, codice: 'RICHIESTA_GDPR_IN_CORSO' });

  const dettaglio = await api('GET', `/gdpr/${richiestaId}`, { token: studente.token });
  expect(dettaglio).toMatchObject({ stato: 'PENDING', ambitoCancellazione: 'TUTTI', approvata: false, motivazioneRifiuto: null, dataEvasione: null });
  expect(dettaglio.certificati.map((c) => c.stato)).toEqual(['VALID', 'REVOKED']);
  expect(new Date(dettaglio.dataLimite) - new Date(dettaglio.dataRichiesta)).toBe(72 * 3600 * 1000);

  const txHash = ambiente.chain.transazione('IN_ATTESA');
  await api('POST', `/gdpr/${richiestaId}/tx`, { token, corpo: { txHash }, atteso: 409, codice: 'PRATICA_NON_APPROVATA' });
  expect(await api('POST', `/gdpr/${richiestaId}/approve`, { token, corpo: operatore })).toEqual({
    richiestaId, stato: 'PENDING', certificateIds: [valido, revocato],
  });
  await api('POST', `/gdpr/${richiestaId}/reject`, { token, corpo: { ...operatore, motivazione: 'x' }, atteso: 409, codice: 'STATO_NON_VALIDO' });
  expect(await api('POST', `/gdpr/${richiestaId}/tx`, { token, corpo: { txHash } })).toEqual({ richiestaId, stato: 'PENDING' });
  expect(await api('POST', `/gdpr/${richiestaId}/failure`, { token, corpo: { causa: 'TX_FALLITA' } })).toEqual({ richiestaId, stato: 'PENDING' });
  expect([ambiente.servizi.chiavi.size, ambiente.servizi.file.size]).toEqual([2, 2]); // mai prima di SBTBurned

  ambiente.servizi.guasti.ipfs = true;
  ambiente.chain.brucia([valido, revocato]);
  await leggiEventi();
  await eseguiRimozioni();
  expect((await api('GET', `/gdpr/${richiestaId}`, { token })).stato).toBe('PENDING'); // il file c'è ancora
  ambiente.servizi.guasti.ipfs = false;
  await eseguiRimozioni();
  await eseguiRimozioni();
  const finale = await api('GET', `/gdpr/${richiestaId}`, { token });
  expect(finale).toMatchObject({ stato: 'COMPLETATA', titolare: null, dataEvasione: expect.any(String) });

  expect([ambiente.servizi.chiavi.size, ambiente.servizi.file.size]).toEqual([0, 0]);
  expect(await riga(valido)).toMatchObject({
    stato: 'BURNED_GDPR', titolo_studio: null, data_conseguimento: null, salt: null, cid_ipfs: null, key_id_kms: null,
    motivo_revoca: null, titolare_id: null, wallet_titolare: null, tx_hash_emissione: null, tx_hash_revoca: null,
  });
  expect((await query("SELECT 1 FROM utente WHERE ruolo = 'TITOLARE'")).rowCount).toBe(0);
  await query('DELETE FROM sincronizzazione_blockchain'); // come dopo un ripristino: si rilegge tutto
  await leggiEventi();
  expect((await riga(valido)).stato).toBe('BURNED_GDPR');
});

test('un solo ateneo: l’account resta; il rifiuto vuole la motivazione', async () => {
  const [a, b, studente] = [await creaAteneo('UNISA'), await creaAteneo('UNINA'), await creaStudente()];
  const diA = await emetti(a, studente);
  await emetti(b, studente);
  const { richieste: [{ richiestaId }] } = await apri(studente, { tipo: 'ATENEI', enteIds: [a.id] });
  expect((await api('GET', `/gdpr/${richiestaId}`, { token: a.token })).ambitoCancellazione).toBe('UNISA');
  await api('GET', `/gdpr/${richiestaId}`, { token: b.token, atteso: 404, codice: 'NON_TROVATO' });
  await api('POST', `/gdpr/${richiestaId}/approve`, { token: b.token, corpo: operatore, atteso: 404, codice: 'NON_TROVATO' });

  await api('POST', `/gdpr/${richiestaId}/reject`, { token: a.token, corpo: operatore, atteso: 400, codice: 'MOTIVAZIONE_OBBLIGATORIA' });
  const corpo = { ...operatore, motivazione: 'Obbligo di conservazione' };
  expect(await api('POST', `/gdpr/${richiestaId}/reject`, { token: a.token, corpo })).toEqual({ richiestaId, stato: 'REJECTED' });
  expect(await api('GET', `/gdpr/${richiestaId}`, { token: studente.token })).toMatchObject({ stato: 'REJECTED', motivazioneRifiuto: 'Obbligo di conservazione' });

  await apri(studente, { tipo: 'ATENEI', enteIds: [a.id] }); // dopo un rifiuto si può richiedere
  ambiente.chain.brucia([diA]);
  await leggiEventi();
  await eseguiRimozioni();
  expect((await api('GET', '/certificates', { token: studente.token })).elementi).toHaveLength(1);
});

test('controlli all’apertura', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  await apri(studente, TUTTI, { persona: LUIGI, atteso: 403, codice: 'PROFILO_NON_CORRISPONDENTE' });
  await apri(studente, TUTTI, { atteso: 409, codice: 'NESSUN_CERTIFICATO' });
  await emetti(ateneo, studente);
  const altro = await creaAteneo('UNINA');
  await apri(studente, { tipo: 'ATENEI', enteIds: [altro.id] }, { atteso: 409, codice: 'NESSUN_CERTIFICATO' });
  await prepara(ateneo, studente);
  await apri(studente, TUTTI, { atteso: 409, codice: 'EMISSIONE_IN_CORSO' });
});

test('burn senza alcuna richiesta: lo shredding si fa lo stesso', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  const id = await emetti(ateneo, studente);
  ambiente.chain.brucia([id]);
  await leggiEventi();
  await eseguiRimozioni();
  await eseguiRimozioni();
  expect((await riga(id)).stato).toBe('BURNED_GDPR');
  expect([ambiente.servizi.chiavi.size, ambiente.servizi.file.size]).toEqual([0, 0]);
});

test('ateneo revocato: decide il Consorzio con una sola proposta per tutti i certificati', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  const ids = [await emetti(ateneo, studente), await emetti(ateneo, studente)];
  await revocaAteneo(ateneo);
  const { richieste: [{ richiestaId }] } = await apri(studente);
  const token = await tokenGarante();
  const [proposta] = (await api('GET', '/consortium-actions?stato=PENDING', { token })).elementi;
  expect(proposta).toMatchObject({ tipoAzione: 'CANCELLAZIONE_GDPR', richiestaId, certificateIds: ids, nuovoWallet: null });

  await vota('/consortium-actions', proposta.propostaId, 0, 'REJECT', { atteso: 400, codice: 'MOTIVAZIONE_OBBLIGATORIA' });
  await vota('/consortium-actions', proposta.propostaId, 0, 'REJECT', { motivazione: 'Primo motivo' });
  await vota('/consortium-actions', proposta.propostaId, 1, 'REJECT', { motivazione: 'Secondo motivo' });
  expect((await api('GET', '/gdpr', { token })).elementi[0]).toMatchObject({ stato: 'REJECTED', motivazioneRifiuto: 'Primo motivo' });

  await apri(studente);
  const [seconda] = (await api('GET', '/consortium-actions?stato=PENDING', { token })).elementi;
  await approvaEdEsegui('/consortium-actions', seconda.propostaId);
  await eseguiRimozioni();
  await eseguiRimozioni();
  expect((await api('GET', '/gdpr', { token })).elementi.map((g) => g.stato).sort()).toEqual(['COMPLETATA', 'REJECTED']);
});

test('J7: un solo avviso dopo 48 ore, senza dati dello studente', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  await emetti(ateneo, studente);
  await apri(studente);
  await scadenzeGdpr();
  await query("UPDATE richiesta_gdpr SET data_richiesta = now() - interval '49 hours'");
  await scadenzeGdpr();
  await scadenzeGdpr();
  const messaggi = await readdir(env.PEC_OUTBOX_DIR);
  expect(messaggi).toHaveLength(1);
  const testo = await readFile(path.join(env.PEC_OUTBOX_DIR, messaggi[0]), 'utf8');
  expect(testo).toContain('A: unisa@pec.esempio.it');
  expect(testo).not.toMatch(/Mario|Rossi|RSSMRA/);
});
