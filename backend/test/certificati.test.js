// UC-03, UC-04, UC-07, J2, J3, J6
import { createDecipheriv } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { describe, expect, test } from 'vitest';
import { saltDalPdf } from '../scripts/salt-dal-pdf.js';
import { query } from '../src/db/pool.js';
import { emissioniScadute } from '../src/jobs/emissioniScadute.js';
import { leggiEventi } from '../src/jobs/lettoreEventi.js';
import { revocheScadute } from '../src/jobs/revocheScadute.js';
import { calcolaSaltedHash } from '../src/services/pdfService.js';
import { eseguiRimozioni } from '../src/services/rimozioneService.js';
import { ambiente, api, basso, creaAteneo, creaStudente, emetti, prepara, preparaAmbiente, revocaAteneo } from './aiuti.js';

preparaAmbiente();

const stato = async (id) => (await query('SELECT stato FROM certificato WHERE certificate_id = $1', [id])).rows[0]?.stato;
const conta = async (tabella) => (await query(`SELECT 1 FROM ${tabella}`)).rowCount;
const archivi = () => [ambiente.servizi.chiavi.size, ambiente.servizi.file.size];

async function scenario() {
  return { ateneo: await creaAteneo(), studente: await creaStudente() };
}

describe('UC-03: emissione', () => {
  test('ricerca, preparazione, conio e lettura', async () => {
    const { ateneo, studente } = await scenario();
    const { token } = ateneo;
    expect(await api('GET', '/students?cf=rssmra00a01h703x', { token })).toEqual({
      titolareId: studente.id, nome: 'Mario', cognome: 'Rossi', walletAddress: basso(studente.wallet),
    });
    await api('GET', '/students?cf=AAAAAA00A01H703X', { token, atteso: 404, codice: 'STUDENTE_NON_TROVATO' });

    const p = await prepara(ateneo, studente);
    expect(p).toEqual({
      certificateId: expect.stringMatching(/^0x[0-9a-f]{64}$/), saltedHash: expect.stringMatching(/^0x[0-9a-f]{64}$/),
      studentWallet: basso(studente.wallet), deadline: expect.any(Number),
    });
    expect(Math.abs(p.deadline - Date.now() / 1000 - 1200)).toBeLessThan(10);
    expect((await api('GET', '/certificates', { token: studente.token })).elementi).toEqual([]);

    const txHash = ambiente.chain.conia(p, basso(ateneo.wallet));
    expect(await api('POST', `/certificates/${p.certificateId}/tx`, { token, corpo: { txHash } })).toEqual({
      certificateId: p.certificateId, stato: 'PRELIMINARE', txHash,
    });
    await leggiEventi();
    // La stessa chiamata arrivata dopo l'evento non è un errore; un'altra transazione sì.
    expect((await api('POST', `/certificates/${p.certificateId}/tx`, { token, corpo: { txHash } })).stato).toBe('VALID');
    await api('POST', `/certificates/${p.certificateId}/tx`, { token, corpo: { txHash: p.saltedHash }, atteso: 409, codice: 'STATO_NON_VALIDO' });

    const certificato = await api('GET', `/certificates/${p.certificateId}`, { token });
    expect(certificato).toEqual({
      certificateId: p.certificateId, tokenIdSBT: '1', titoloStudio: 'Laurea in Informatica', dataConseguimento: '2026-10-15',
      dataEmissione: new Date(ambiente.chain.timestamp * 1000).toISOString(), stato: 'VALID', revocaInCorso: false,
      motivoRevoca: null, previousCertificateId: null, walletTitolare: basso(studente.wallet),
      ente: { id: ateneo.id, denominazioneUfficiale: 'Università UNISA', codiceAteneo: 'UNISA' },
      titolare: { id: studente.id, nome: 'Mario', cognome: 'Rossi' }, txHash,
    });
    const audit = await api('GET', `/certificates/${p.certificateId}/audit`, { token });
    expect(audit.elementi.map((v) => [v.azione, v.operatoreId])).toEqual([['PREPARA_EMISSIONE', 'MAT-0042'], ['EMISSIONE_CONFERMATA', null]]);

    const altro = await creaAteneo('UNINA');
    await api('GET', `/certificates/${p.certificateId}`, { token: altro.token, atteso: 404, codice: 'NON_TROVATO' });
  });

  test('controlli di prepare', async () => {
    const { ateneo, studente } = await scenario();
    const pdfNonValido = { atteso: 400, codice: 'PDF_NON_VALIDO' };
    await prepara(ateneo, studente, { pdf: Buffer.from('non un pdf'), ...pdfNonValido });
    await prepara(ateneo, studente, { pdf: Buffer.from('%PDF-1.7 rotto'), ...pdfNonValido });
    await prepara(ateneo, studente, { pdf: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(11 * 1024 * 1024)]), ...pdfNonValido });
    const senzaFile = request(ambiente.app).post('/api/certificates/prepare').set('Authorization', `Bearer ${ateneo.token}`).field('a', 'b');
    expect((await senzaFile).body.errore.codice).toBe('PDF_NON_VALIDO');
    await prepara(ateneo, studente, { campi: { dataConseguimento: '2026-02-30' }, atteso: 400, codice: 'VALIDAZIONE' });
    await prepara(ateneo, studente, { campi: { studentWallet: ateneo.wallet.address }, atteso: 409, codice: 'WALLET_NON_CORRISPONDENTE' });
    await prepara(ateneo, studente, { campi: { titolareId: ateneo.id }, atteso: 404, codice: 'NON_TROVATO' });
    ambiente.chain.atenei.clear(); // accreditato nel database ma non on-chain
    await prepara(ateneo, studente, { atteso: 403, codice: 'ENTE_NON_ACCREDITATO' });
    expect(await conta('certificato')).toBe(0);
    expect(archivi()).toEqual([0, 0]);
  });

  test('se IPFS o KMS non rispondono non resta nulla', async () => {
    const { ateneo, studente } = await scenario();
    ambiente.servizi.guasti.ipfs = true;
    await prepara(ateneo, studente, { atteso: 503, codice: 'ERRORE_IPFS' });
    await eseguiRimozioni();
    expect([await conta('certificato'), await conta('rimozione_pendente'), ...archivi()]).toEqual([0, 0, 0, 0]);
    Object.assign(ambiente.servizi.guasti, { ipfs: false, kms: true });
    await prepara(ateneo, studente, { atteso: 503, codice: 'SERVIZIO_NON_DISPONIBILE' });
    expect(await conta('certificato')).toBe(0);
  });

  test('evento con hash diverso dal database: nessuna modifica', async () => {
    const { ateneo, studente } = await scenario();
    const p = await prepara(ateneo, studente);
    ambiente.chain.conia({ ...p, saltedHash: p.certificateId }, basso(ateneo.wallet));
    await leggiEventi();
    expect(await stato(p.certificateId)).toBe('PRELIMINARE');
  });
});

describe('Regole del rollback (§5.6), una per riga', () => {
  // [descrizione, stato della transazione registrata, causa, esito atteso]
  const RIGHE = [
    ['transazione in attesa', 'IN_ATTESA', 'TX_FALLITA', 'TRANSAZIONE_IN_CORSO'],
    ['ricevuta fallita', 'FALLITA', 'TX_FALLITA', null],
    ['TX_FALLITA senza ricevuta', 'SCONOSCIUTA', 'TX_FALLITA', 'TRANSAZIONE_IN_CORSO'],
    ['TX_FALLITA senza txHash', null, 'TX_FALLITA', 'TRANSAZIONE_IN_CORSO'],
    ['firma rifiutata senza txHash', null, 'FIRMA_RIFIUTATA', null],
    ['firma rifiutata ma txHash registrato', 'IN_ATTESA', 'FIRMA_RIFIUTATA', 'TRANSAZIONE_IN_CORSO'],
  ];

  test.each(RIGHE)('emissione: %s', async (_, transazione, causa, codice) => {
    const { ateneo, studente } = await scenario();
    const { certificateId } = await prepara(ateneo, studente);
    const { token } = ateneo;
    if (transazione) await api('POST', `/certificates/${certificateId}/tx`, { token, corpo: { txHash: ambiente.chain.transazione(transazione) } });
    const esito = await api('POST', `/certificates/${certificateId}/rollback`, { token, corpo: { causa }, ...(codice && { atteso: 409, codice }) });
    await eseguiRimozioni();
    if (!codice) expect(esito).toEqual({ certificateId, annullato: true });
    expect(await stato(certificateId)).toBe(codice ? 'PRELIMINARE' : undefined);
    expect(archivi()).toEqual(codice ? [1, 1] : [0, 0]);
  });

  test('emissione già on-chain: finalizza e 409', async () => {
    const { ateneo, studente } = await scenario();
    const p = await prepara(ateneo, studente);
    ambiente.chain.conia(p, basso(ateneo.wallet));
    const opzioni = { token: ateneo.token, corpo: { causa: 'FIRMA_RIFIUTATA' }, atteso: 409, codice: 'CERTIFICATO_GIA_EMESSO' };
    await api('POST', `/certificates/${p.certificateId}/rollback`, opzioni);
    expect(await stato(p.certificateId)).toBe('VALID');
    await leggiEventi(); // l'evento arriva dopo: nessun problema
    await api('POST', `/certificates/${p.certificateId}/rollback`, opzioni);
  });

  test.each(RIGHE)('revoca: %s', async (_, transazione, causa, codice) => {
    const { ateneo, studente } = await scenario();
    const id = await emetti(ateneo, studente);
    const { token } = ateneo;
    await api('POST', `/certificates/${id}/revoke`, { token, corpo: { motivazione: 'x', operatoreId: 'M' }, atteso: 201 });
    if (transazione) await api('POST', `/certificates/${id}/revoke/tx`, { token, corpo: { txHash: ambiente.chain.transazione(transazione) } });
    await api('POST', `/certificates/${id}/revoke/rollback`, { token, corpo: { causa }, ...(codice && { atteso: 409, codice }) });
    expect([await stato(id), await conta('pratica_revoca')]).toEqual(['VALID', codice ? 1 : 0]);
  });

  test('revoca già on-chain: finalizza e 409', async () => {
    const { ateneo, studente } = await scenario();
    const id = await emetti(ateneo, studente);
    await api('POST', `/certificates/${id}/revoke`, { token: ateneo.token, corpo: { motivazione: 'x', operatoreId: 'M' }, atteso: 201 });
    ambiente.chain.revoca(id);
    await api('POST', `/certificates/${id}/revoke/rollback`, { token: ateneo.token, corpo: { causa: 'TX_FALLITA' }, atteso: 409, codice: 'CERTIFICATO_GIA_REVOCATO' });
    expect(await stato(id)).toBe('REVOKED');
  });
});

describe('UC-04: revoca e sostituzione', () => {
  test('giro completo', async () => {
    const { ateneo, studente } = await scenario();
    const { token } = ateneo;
    const id = await emetti(ateneo, studente);
    const corpo = { motivazione: 'Errore nella data', operatoreId: 'MAT-0042' };
    const altro = await creaAteneo('UNINA');
    await api('POST', `/certificates/${id}/revoke`, { token: altro.token, corpo, atteso: 403, codice: 'NON_EMITTENTE_ORIGINALE' });
    expect(await api('POST', `/certificates/${id}/revoke`, { token, corpo, atteso: 201 })).toEqual({
      praticaId: expect.any(String), certificateId: id, statoPratica: 'PENDING_REVOCATION',
    });
    await api('POST', `/certificates/${id}/revoke`, { token, corpo, atteso: 409, codice: 'REVOCA_GIA_IN_CORSO' });
    expect(await api('GET', `/certificates/${id}`, { token })).toMatchObject({ stato: 'VALID', revocaInCorso: true });
    await prepara(ateneo, studente, { campi: { previousCertificateId: id }, atteso: 400, codice: 'CERTIFICATO_PRECEDENTE_NON_VALIDO' });

    const txHash = ambiente.chain.revoca(id);
    expect(await api('POST', `/certificates/${id}/revoke/tx`, { token, corpo: { txHash } })).toEqual({ certificateId: id, stato: 'VALID', txHash });
    await leggiEventi();
    expect((await api('POST', `/certificates/${id}/revoke/tx`, { token, corpo: { txHash } })).stato).toBe('REVOKED');
    expect(await api('GET', `/certificates/${id}`, { token })).toMatchObject({ stato: 'REVOKED', motivoRevoca: 'Errore nella data', revocaInCorso: false });
    // Lo studente vede la revoca ma non il motivo.
    expect(await api('GET', `/certificates/${id}`, { token: studente.token })).toMatchObject({ stato: 'REVOKED', motivoRevoca: null });
    await api('POST', `/certificates/${id}/revoke`, { token, corpo, atteso: 409, codice: 'STATO_NON_VALIDO' });

    const nuovo = await emetti(ateneo, studente, { previousCertificateId: id });
    expect((await api('GET', `/certificates/${nuovo}`, { token })).previousCertificateId).toBe(id);
    await prepara(ateneo, studente, { campi: { previousCertificateId: id }, atteso: 400, codice: 'CERTIFICATO_PRECEDENTE_NON_VALIDO' });
  });

  test('revoca on-chain senza pratica: motivazione "Non disponibile"', async () => {
    const { ateneo, studente } = await scenario();
    const id = await emetti(ateneo, studente);
    ambiente.chain.revoca(id);
    await leggiEventi();
    expect((await api('GET', `/certificates/${id}`, { token: ateneo.token })).motivoRevoca).toBe('Non disponibile');
  });
});

describe('UC-07: download', () => {
  test('il PDF decifrato ha il Salted Hash registrato on-chain; Salt, CID e keyId non escono mai', async () => {
    const { ateneo, studente } = await scenario();
    const id = await emetti(ateneo, studente);
    const risposta = await request(ambiente.app).get(`/api/certificates/${id}/download`).set('Authorization', `Bearer ${studente.token}`);
    expect(risposta.status).toBe(200);
    expect(risposta.headers['cache-control']).toBe('no-store');
    expect(risposta.body.nomeFile).toBe(`certificato_${id.slice(2, 10)}.pdf`);

    const byte = Buffer.from(risposta.body.encryptedPDF, 'base64');
    const decifratore = createDecipheriv('aes-256-gcm', Buffer.from(risposta.body.aesKey, 'base64'), byte.subarray(0, 12));
    decifratore.setAuthTag(byte.subarray(-16));
    const pdf = Buffer.concat([decifratore.update(byte.subarray(12, -16)), decifratore.final()]);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
    const salt = await saltDalPdf(pdf);
    expect(calcolaSaltedHash(pdf, salt)).toBe(ambiente.chain.certificati.get(id).saltedHash);

    const [cid] = ambiente.servizi.file.keys();
    const [keyId] = ambiente.servizi.chiavi.keys();
    const tutto = JSON.stringify([
      await api('GET', `/certificates/${id}`, { token: ateneo.token }), await api('GET', '/certificates', { token: studente.token }), risposta.body,
    ]);
    for (const segreto of [salt, cid, keyId]) expect(tutto).not.toContain(segreto);
  });

  test('chi non può scaricare', async () => {
    const { ateneo, studente } = await scenario();
    const id = await emetti(ateneo, studente);
    const altro = await creaStudente({ codiceFiscale: 'VRDLGU00A01H703X', nome: 'Luigi', cognome: 'Verdi' });
    const scarica = (token, atteso, codice) => api('GET', `/certificates/${id}/download`, { token, atteso, codice });
    await scarica(ateneo.token, 403, 'RUOLO_NON_AUTORIZZATO');
    await scarica(altro.token, 403, 'NON_TITOLARE');
    // Revocato on-chain ma l'evento non è ancora stato letto: decide la blockchain.
    ambiente.chain.certificati.get(id).stato = 2;
    await scarica(studente.token, 403, 'CERTIFICATO_NON_SCARICABILE');
    Object.assign(ambiente.chain.certificati.get(id), { stato: 1, wallet: basso(altro.wallet) });
    await scarica(studente.token, 403, 'NON_TITOLARE');
  });
});

describe('Job', () => {
  const invecchia = (tabella) => query(`UPDATE ${tabella} SET creato_il = now() - interval '31 minutes'`);

  test('J2: aspetta la deadline sull’orologio della blockchain, poi elimina tutto', async () => {
    const { ateneo, studente } = await scenario();
    const { certificateId, deadline } = await prepara(ateneo, studente);
    ambiente.chain.timestamp = deadline + 1;
    await emissioniScadute(); // creato da meno di 30 minuti
    expect(await stato(certificateId)).toBe('PRELIMINARE');
    await invecchia('certificato');
    ambiente.chain.timestamp = deadline; // l'ultimo istante in cui il conio è ancora valido
    await emissioniScadute();
    expect(await stato(certificateId)).toBe('PRELIMINARE');
    ambiente.chain.timestamp = deadline + 1;
    await emissioniScadute();
    await eseguiRimozioni();
    expect([await conta('certificato'), ...archivi()]).toEqual([0, 0, 0]);
  });

  test('J2: se è già on-chain lo conferma', async () => {
    const { ateneo, studente } = await scenario();
    const p = await prepara(ateneo, studente);
    ambiente.chain.conia(p, basso(ateneo.wallet));
    await invecchia('certificato');
    await emissioniScadute();
    expect(await stato(p.certificateId)).toBe('VALID');
  });

  test('J3: conferma, rinvia o elimina la pratica', async () => {
    const { ateneo, studente } = await scenario();
    const ids = [await emetti(ateneo, studente), await emetti(ateneo, studente), await emetti(ateneo, studente)];
    for (const id of ids) await api('POST', `/certificates/${id}/revoke`, { token: ateneo.token, corpo: { motivazione: 'x', operatoreId: 'M' }, atteso: 201 });
    ambiente.chain.revoca(ids[0]);
    await api('POST', `/certificates/${ids[1]}/revoke/tx`, { token: ateneo.token, corpo: { txHash: ambiente.chain.transazione('IN_ATTESA') } });
    await invecchia('pratica_revoca');
    await revocheScadute();
    expect(await Promise.all(ids.map(stato))).toEqual(['REVOKED', 'VALID', 'VALID']);
    expect((await query('SELECT certificate_id FROM pratica_revoca')).rows).toEqual([{ certificate_id: ids[1] }]);
  });

  test('J6: riprende da dove si era fermato', async () => {
    const { ateneo, studente } = await scenario();
    const { certificateId } = await prepara(ateneo, studente);
    ambiente.servizi.guasti.ipfs = true;
    await api('POST', `/certificates/${certificateId}/rollback`, { token: ateneo.token, corpo: { causa: 'FIRMA_RIFIUTATA' } });
    await eseguiRimozioni();
    const { rows } = await query('SELECT kms_fatto, ipfs_fatto FROM rimozione_pendente');
    expect(rows).toEqual([{ kms_fatto: true, ipfs_fatto: false }]);
    ambiente.servizi.guasti.ipfs = false;
    await eseguiRimozioni();
    await eseguiRimozioni();
    expect([await conta('rimozione_pendente'), ...archivi()]).toEqual([0, 0, 0]);
  });

  test('IssuerRevoked annulla subito conii e revoche preliminari dell’ateneo', async () => {
    const { ateneo, studente } = await scenario();
    const valido = await emetti(ateneo, studente);
    await api('POST', `/certificates/${valido}/revoke`, { token: ateneo.token, corpo: { motivazione: 'x', operatoreId: 'M' }, atteso: 201 });
    const { certificateId } = await prepara(ateneo, studente);
    await revocaAteneo(ateneo);
    expect([await stato(valido), await stato(certificateId), await conta('pratica_revoca')]).toEqual(['VALID', undefined, 0]);
  });
});
