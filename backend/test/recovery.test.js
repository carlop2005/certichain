// UC-05, compreso il ramo del Consorzio
import { Wallet } from 'ethers';
import { expect, test } from 'vitest';
import { query } from '../src/db/pool.js';
import { leggiEventi } from '../src/jobs/lettoreEventi.js';
import {
  ambiente, api, approvaEdEsegui, apriRecovery, asserzione, basso, creaAteneo, creaStudente, emetti, prepara, preparaAmbiente,
  revocaAteneo, tokenGarante, vota,
} from './aiuti.js';

preparaAmbiente();

const statoPratica = () => api('POST', '/recovery/status', { corpo: { asserzioneSpid: asserzione() } });
const walletDi = async (id) => (await query('SELECT wallet_address FROM utente WHERE id = $1', [id])).rows[0].wallet_address;
const approva = (ateneo, id, opzioni) => api('POST', `/recovery/${id}/approve`, { token: ateneo.token, corpo: { operatoreId: 'M' }, ...opzioni });

test('due atenei, uno revocato: il wallet cambia solo alla fine', async () => {
  const [a, b, studente] = [await creaAteneo('UNISA'), await creaAteneo('UNINA'), await creaStudente()];
  const [diA, diB] = [await emetti(a, studente), await emetti(b, studente)];
  await revocaAteneo(b);

  const nuovo = Wallet.createRandom();
  const { richiestaId, ...resto } = await apriRecovery(nuovo);
  expect(resto).toEqual({ stato: 'PENDING', certificatiDaRiemettere: 2 });
  await apriRecovery(Wallet.createRandom(), { atteso: 409, codice: 'RECOVERY_GIA_ATTIVA' });
  await prepara(a, studente, { atteso: 409, codice: 'RECOVERY_IN_CORSO' });

  // Ognuno vede solo i certificati su cui può agire.
  const { token } = a;
  const pratica = await api('GET', `/recovery/${richiestaId}`, { token });
  expect(pratica).toMatchObject({
    vecchioWallet: basso(studente.wallet), nuovoWallet: basso(nuovo),
    titolare: { id: studente.id, nome: 'Mario', cognome: 'Rossi', codiceFiscale: 'RSSMRA00A01H703X' },
    certificati: [{ certificateId: diA, titoloStudio: 'Laurea in Informatica', approvato: false, riemesso: false }],
  });
  const perGarante = await api('GET', '/recovery', { token: await tokenGarante() });
  expect(perGarante.elementi[0].certificati.map((c) => c.certificateId)).toEqual([diB]);

  const riga = `/recovery/${richiestaId}/certificates/${diA}`;
  const txHash = ambiente.chain.transazione('IN_ATTESA');
  await api('POST', `${riga}/tx`, { token, corpo: { txHash }, atteso: 409, codice: 'RECOVERY_NON_APPROVATA' });
  expect(await approva(a, richiestaId)).toEqual({ richiestaId, stato: 'IN_CORSO', nuovoWallet: basso(nuovo), certificateIds: [diA] });
  expect(await api('POST', `${riga}/tx`, { token, corpo: { txHash } })).toEqual({ certificateId: diA, riemesso: false, txHash });
  expect(await api('POST', `${riga}/failure`, { token, corpo: { causa: 'TX_FALLITA' } })).toEqual({ certificateId: diA, riemesso: false });

  ambiente.chain.riemetti(diA, basso(nuovo));
  await api('POST', `${riga}/failure`, { token, corpo: { causa: 'TX_FALLITA' }, atteso: 409, codice: 'CERTIFICATO_GIA_RIEMESSO' });
  await leggiEventi();
  expect(await statoPratica()).toMatchObject({ stato: 'IN_CORSO', totali: 2, riemessi: 1 });
  expect(await walletDi(studente.id)).toBe(basso(studente.wallet));

  const garante = await tokenGarante();
  const { elementi } = await api('GET', '/consortium-actions?stato=PENDING', { token: garante });
  expect(elementi).toHaveLength(1);
  expect(elementi[0]).toMatchObject({ tipoAzione: 'RIEMISSIONE_SBT', richiestaId, certificateIds: [diB], nuovoWallet: basso(nuovo) });
  await approvaEdEsegui('/consortium-actions', elementi[0].propostaId);

  expect(await statoPratica()).toMatchObject({ stato: 'COMPLETATA', totali: 2, riemessi: 2 });
  expect(await walletDi(studente.id)).toBe(basso(nuovo));
  await api('GET', '/certificates', { token: studente.token, atteso: 401, codice: 'NON_AUTENTICATO' });
  await approva(a, richiestaId, { atteso: 409, codice: 'STATO_NON_VALIDO' });
});

test('ateneo revocato DOPO l’apertura: le proposte nascono da sole e si possono riaprire', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  await emetti(ateneo, studente);
  const { richiestaId } = await apriRecovery(Wallet.createRandom());
  const token = await tokenGarante();
  const riapri = (opzioni) =>
    api('POST', '/consortium-actions', { token, corpo: { tipoAzione: 'RIEMISSIONE_SBT', richiestaId, enteId: ateneo.id }, ...opzioni });
  await riapri({ atteso: 409, codice: 'ENTE_NON_REVOCATO' });
  await revocaAteneo(ateneo);
  const [{ propostaId }] = (await api('GET', '/consortium-actions', { token })).elementi;
  await riapri({ atteso: 409, codice: 'PROPOSTA_GIA_ATTIVA' });
  await vota('/consortium-actions', propostaId, 0, 'REJECT');
  await vota('/consortium-actions', propostaId, 1, 'REJECT');
  const { propostaIds } = await riapri({ atteso: 201 });
  await approvaEdEsegui('/consortium-actions', propostaIds[0]);
  expect((await statoPratica()).stato).toBe('COMPLETATA');
});

test('rifiuti: quelli con asterisco restano registrati come REJECTED', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  await apriRecovery(ateneo.wallet, { atteso: 409, codice: 'WALLET_GIA_IN_USO' });
  await apriRecovery(Wallet.createRandom(), { chiFirma: studente.wallet, atteso: 400, codice: 'FIRMA_NON_VALIDA' });
  await apriRecovery(Wallet.createRandom(), {
    persona: { codiceFiscale: 'VRDLGU00A01H703X', nome: 'Luigi', cognome: 'Verdi' }, atteso: 403, codice: 'PROFILO_NON_CORRISPONDENTE',
  });
  await apriRecovery(Wallet.createRandom(), { atteso: 409, codice: 'NESSUN_CERTIFICATO_VALIDO' });
  const { rows } = await query('SELECT stato, titolare_id IS NULL AS senza_profilo, codice_fiscale_hmac IS NOT NULL AS con_hmac FROM richiesta_recovery ORDER BY data_richiesta');
  expect(rows).toEqual([
    { stato: 'REJECTED', senza_profilo: false, con_hmac: false },
    { stato: 'REJECTED', senza_profilo: true, con_hmac: true },
    { stato: 'REJECTED', senza_profilo: false, con_hmac: false },
  ]);
  const sconosciuto = asserzione({ codiceFiscale: 'BNCLRA00A01H703X', nome: 'Lara', cognome: 'Bianchi' });
  await api('POST', '/recovery/status', { corpo: { asserzioneSpid: sconosciuto }, atteso: 404, codice: 'NESSUNA_RICHIESTA' });
});

test('un conio confermato durante il recovery entra nell’elenco', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  const primo = await emetti(ateneo, studente);
  const inVolo = await prepara(ateneo, studente);
  const nuovo = Wallet.createRandom();
  await apriRecovery(nuovo);
  ambiente.chain.riemetti(primo, basso(nuovo));
  await leggiEventi();
  expect((await statoPratica()).stato).toBe('IN_CORSO'); // il conio in volo tiene aperta la pratica
  ambiente.chain.conia(inVolo, basso(ateneo.wallet));
  await leggiEventi();
  expect(await statoPratica()).toMatchObject({ stato: 'IN_CORSO', totali: 2, riemessi: 1 });
  ambiente.chain.riemetti(inVolo.certificateId, basso(nuovo));
  await leggiEventi();
  expect((await statoPratica()).stato).toBe('COMPLETATA');
});

test('se l’ultimo certificato rimasto viene revocato, il recovery si completa', async () => {
  const [ateneo, studente] = [await creaAteneo(), await creaStudente()];
  const [uno, due] = [await emetti(ateneo, studente), await emetti(ateneo, studente)];
  const nuovo = Wallet.createRandom();
  await apriRecovery(nuovo);
  ambiente.chain.riemetti(uno, basso(nuovo));
  ambiente.chain.revoca(due);
  await leggiEventi();
  expect(await statoPratica()).toMatchObject({ stato: 'COMPLETATA', totali: 1, riemessi: 1 });
  expect(await walletDi(studente.id)).toBe(basso(nuovo));
});
