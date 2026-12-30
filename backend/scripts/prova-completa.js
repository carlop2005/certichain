// PROVA END-TO-END: esegue tutti i casi d'uso del Backend con la blockchain locale vera, al posto di Frontend e MetaMask.
// Servono: nodo Hardhat con i contratti, database con i soli Garanti, Backend acceso, KMS e IPFS (veri o finti).
// Uso: npm run prova:completa       (da uno a tre minuti; si ferma al primo errore)
import assert from 'node:assert/strict';
import { createDecipheriv, randomBytes } from 'node:crypto';
import { setTimeout as attendi } from 'node:timers/promises';
import { Contract, JsonRpcProvider, NonceManager } from 'ethers';
import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import { env } from '../src/config/env.js';
import { leggiShared } from '../src/config/shared.js';
import { calcolaSaltedHash } from '../src/services/pdfService.js';
import { costruisciMessaggioPossesso } from '../src/utils/messaggi.js';
import { creaAsserzione } from './asserzione-prova.js';
import { walletHardhat } from './firma-prova.js';
import { saltDalPdf } from './salt-dal-pdf.js';

const API = `http://localhost:${env.PORT}/api`;
const deployment = leggiShared(`deployments/${env.CHAIN_ID}.json`);
const { governance } = leggiShared('eip712.json');
const rete = new JsonRpcProvider(env.RPC_URL, env.CHAIN_ID, { staticNetwork: true, cacheTimeout: -1 });

const [garante1, garante2, , ateneoA, ateneoB, studente, , nuovoWallet] = [2, 3, 4, 5, 6, 7, 8, 9].map(walletHardhat);
const contratto = Object.fromEntries(
  [['A', ateneoA], ['B', ateneoB]].map(([nome, w]) => [
    nome,
    new Contract(deployment.CertiChain, leggiShared('abi/CertiChain.json'), new NonceManager(w.connect(rete))),
  ])
);
const persona = { codiceFiscale: 'RSSMRA00A01H703X', nome: 'Mario', cognome: 'Rossi' };
const passo = (testo) => console.log(`✔ ${testo}`);

/** Chiama l'API e pretende lo stato HTTP indicato. */
async function api(metodo, percorso, { token, corpo, atteso = 200 } = {}) {
  const modulo = corpo instanceof FormData;
  const risposta = await fetch(API + percorso, {
    method: metodo,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(corpo && !modulo && { 'Content-Type': 'application/json' }) },
    body: modulo ? corpo : corpo && JSON.stringify(corpo),
  });
  if (risposta.status === 429) {
    console.log('  (limite di richieste raggiunto: attendo un minuto)');
    await attendi(61_000);
    return api(metodo, percorso, { token, corpo, atteso });
  }
  const json = await risposta.json();
  assert.equal(risposta.status, atteso, `${metodo} ${percorso} → ${JSON.stringify(json)}`);
  return json;
}

/** Aspetta che il lettore eventi aggiorni il database. */
async function finche(descrizione, condizione, secondi = 60) {
  for (let i = 0; i < secondi; i += 1) {
    const valore = await condizione();
    if (valore) return valore;
    await attendi(1000);
  }
  throw new Error(`Tempo scaduto: ${descrizione}`);
}

async function accedi(wallet) {
  const { messaggio } = await api('POST', '/auth/nonce', { corpo: { walletAddress: wallet.address } });
  const corpo = { walletAddress: wallet.address, signature: await wallet.signMessage(messaggio) };
  return (await api('POST', '/auth/login', { corpo })).token;
}

async function provaPossesso(operazione, wallet, riferimento) {
  const emessoIl = new Date().toISOString();
  const testo = costruisciMessaggioPossesso({ operazione, walletAddress: wallet.address, riferimento, emessoIl });
  return { emessoIl, firma: await wallet.signMessage(testo) };
}

function firmaProposta(garante, tipoAzione, campi) {
  const dominio = { ...governance.domain, chainId: env.CHAIN_ID, verifyingContract: deployment.MultiSigGovernance };
  return garante.signTypedData(dominio, governance.types[tipoAzione], { tipoAzione, favorevole: true, ...campi });
}

async function votaInDue(rotta, propostaId, campi) {
  const p = await api('GET', `${rotta}/${propostaId}`, { token: token.garante1 });
  const messaggio = { propostaId, scadenza: p.scadenzaFirma, ...campi(p) };
  let esito;
  for (const [garante, nome] of [[garante1, 'garante1'], [garante2, 'garante2']]) {
    const firmaEIP712 = await firmaProposta(garante, p.tipoAzione, messaggio);
    esito = await api('POST', `${rotta}/${propostaId}/vote`, { token: token[nome], corpo: { voto: 'APPROVE', firmaEIP712 } });
  }
  assert.equal(esito.stato, 'APPROVED');
  await finche('proposta eseguita', async () => (await api('GET', `${rotta}/${propostaId}`, { token: token.garante1 })).stato === 'EXECUTED');
}

async function accredita(wallet, denominazioneUfficiale, codiceAteneo) {
  const { emessoIl, firma } = await provaPossesso('ACCREDITAMENTO', wallet, codiceAteneo);
  const { propostaId } = await api('POST', '/accreditation', {
    atteso: 201,
    corpo: { denominazioneUfficiale, codiceAteneo, contattoIstituzionale: 'ateneo@pec.esempio.it', walletAddress: wallet.address, emessoIl, firmaPossesso: firma },
  });
  await votaInDue('/accreditation', propostaId, () => ({ ente: wallet.address, denominazioneUfficiale }));
}

async function emetti(nome, titolareId, titoloStudio, previousCertificateId = '') {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText(titoloStudio);
  const modulo = new FormData();
  modulo.append('pdf', new Blob([await pdf.save()], { type: 'application/pdf' }), 'diploma.pdf');
  const campi = { titolareId, studentWallet: studente.address, titoloStudio, dataConseguimento: '2026-10-15', operatoreId: 'MAT-0042', previousCertificateId };
  for (const [campo, valore] of Object.entries(campi)) modulo.append(campo, valore);

  const p = await api('POST', '/certificates/prepare', { token: token[nome], corpo: modulo, atteso: 201 });
  const tx = await contratto[nome].mintSBT(p.studentWallet, p.certificateId, p.saltedHash, p.deadline);
  await api('POST', `/certificates/${p.certificateId}/tx`, { token: token[nome], corpo: { txHash: tx.hash } });
  await finche('certificato VALID', async () => (await api('GET', `/certificates/${p.certificateId}`, { token: token[nome] })).stato === 'VALID');
  return p;
}

const token = {};
const health = await api('GET', '/health');
assert.equal(health.stato, 'OK');
passo('/health: tutti i servizi rispondono');

// ---- UC-12, UC-01 ----
token.garante1 = await accedi(garante1);
token.garante2 = await accedi(garante2);
passo('UC-12: login dei Garanti');
await accredita(ateneoA, 'Università degli Studi di Prova A', 'PROVA-A');
await accredita(ateneoB, 'Università degli Studi di Prova B', 'PROVA-B');
token.A = await accedi(ateneoA);
token.B = await accedi(ateneoB);
passo('UC-01: due atenei accreditati on-chain con 2 firme su 3');

// ---- UC-11 ----
const asserzioneSpid = creaAsserzione(persona);
assert.equal((await api('POST', '/registration/verify-identity', { corpo: { asserzioneSpid } })).nome, 'Mario');
const prova = await provaPossesso('REGISTRAZIONE', studente, jwt.decode(asserzioneSpid).jti);
const { titolareId } = await api('POST', '/registration/associate-wallet', {
  atteso: 201,
  corpo: { asserzioneSpid, walletAddress: studente.address, emessoIl: prova.emessoIl, firmaPossesso: prova.firma },
});
passo('UC-11: studente registrato');

// ---- UC-03 ----
assert.equal((await api('GET', `/students?cf=${persona.codiceFiscale}`, { token: token.A })).titolareId, titolareId);
const primo = await emetti('A', titolareId, 'Laurea in Informatica');
const daRevocare = await emetti('A', titolareId, 'Laurea con un errore');
const diB = await emetti('B', titolareId, 'Master in Sicurezza');
passo('UC-03: tre certificati emessi e VALID');

// ---- UC-07 ----
token.studente = await accedi(studente);
const file = await api('GET', `/certificates/${primo.certificateId}/download`, { token: token.studente });
const cifrato = Buffer.from(file.encryptedPDF, 'base64');
const decifratore = createDecipheriv('aes-256-gcm', Buffer.from(file.aesKey, 'base64'), cifrato.subarray(0, 12));
decifratore.setAuthTag(cifrato.subarray(-16));
const pdfScaricato = Buffer.concat([decifratore.update(cifrato.subarray(12, -16)), decifratore.final()]);
// Stessa verifica che UC-09 fa nel browser: SHA-256(PDF + Salt) = impronta on-chain.
const impronta = calcolaSaltedHash(pdfScaricato, await saltDalPdf(pdfScaricato));
assert.equal((await contratto.A.getCertificateData(primo.certificateId)).onChainHash, impronta);
passo("UC-07: PDF scaricato e decifrato, la sua impronta coincide con quella on-chain");

// ---- UC-04 ----
await api('POST', `/certificates/${daRevocare.certificateId}/revoke`, { token: token.A, atteso: 201, corpo: { motivazione: 'Errore nel titolo', operatoreId: 'MAT-0042' } });
const txRevoca = await contratto.A.revoke(daRevocare.certificateId);
await api('POST', `/certificates/${daRevocare.certificateId}/revoke/tx`, { token: token.A, corpo: { txHash: txRevoca.hash } });
await finche('certificato REVOKED', async () => (await api('GET', `/certificates/${daRevocare.certificateId}`, { token: token.A })).stato === 'REVOKED');
await emetti('A', titolareId, 'Laurea corretta', daRevocare.certificateId);
passo('UC-04: certificato revocato e sostituito');

// ---- UC-02 ----
const enteB = (await api('GET', '/issuers?stato=ISSUER', { token: token.garante1 })).elementi.find((e) => e.codiceAteneo === 'PROVA-B');
const propostaRevoca = `0x${randomBytes(32).toString('hex')}`;
const scadenzaFirma = Math.floor(Date.now() / 1000) + 45 * 24 * 60 * 60;
const dataCompromissione = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000);
const campiRevoca = { ente: ateneoB.address, dataCompromissione: dataCompromissione.getTime() / 1000 };
const firmaRevoca = (garante) => firmaProposta(garante, 'REVOCA_ENTE', { propostaId: propostaRevoca, scadenza: scadenzaFirma, ...campiRevoca });
await api('POST', '/revocation', {
  token: token.garante1,
  atteso: 201,
  corpo: { propostaId: propostaRevoca, enteId: enteB.id, motivazione: 'Chiavi rubate', causa: 'COMPROMISSIONE_CHIAVI', dataCompromissione, scadenzaFirma, firmaEIP712: await firmaRevoca(garante1) },
});
await api('POST', `/revocation/${propostaRevoca}/vote`, { token: token.garante2, corpo: { voto: 'APPROVE', firmaEIP712: await firmaRevoca(garante2) } });
await finche('ateneo B REVOKED', async () => (await api('GET', '/issuers?stato=REVOKED', { token: token.garante1 })).elementi.length === 1);
await api('GET', '/certificates', { token: token.B, atteso: 403 });
passo('UC-02: ateneo B revocato, il suo token non funziona più');

// ---- UC-05 ----
const asserzioneRecovery = creaAsserzione(persona);
const provaRecovery = await provaPossesso('RECOVERY', nuovoWallet, jwt.decode(asserzioneRecovery).jti);
const { richiestaId, certificatiDaRiemettere } = await api('POST', '/recovery', {
  atteso: 201,
  corpo: { asserzioneSpid: asserzioneRecovery, nuovoWallet: nuovoWallet.address, emessoIl: provaRecovery.emessoIl, firmaNuovoWallet: provaRecovery.firma },
});
assert.equal(certificatiDaRiemettere, 3);
const { certificateIds } = await api('POST', `/recovery/${richiestaId}/approve`, { token: token.A, corpo: { operatoreId: 'MAT-0042' } });
assert.equal(certificateIds.length, 2);
for (const certificateId of certificateIds) {
  const tx = await contratto.A.burnAndReissueSBT(certificateId, nuovoWallet.address);
  await api('POST', `/recovery/${richiestaId}/certificates/${certificateId}/tx`, { token: token.A, corpo: { txHash: tx.hash } });
}
const asserzioneStato = creaAsserzione(persona); // lo stato non la consuma: vale per tutte le letture
const statoRecovery = () => api('POST', '/recovery/status', { corpo: { asserzioneSpid: asserzioneStato } });
await finche('2 certificati riemessi', async () => (await statoRecovery()).riemessi === 2);
assert.equal((await statoRecovery()).stato, 'IN_CORSO');
await api('GET', '/certificates', { token: token.studente }); // il vecchio wallet è ancora quello del profilo
const [riemissione] = (await api('GET', '/consortium-actions?stato=PENDING', { token: token.garante1 })).elementi;
await votaInDue('/consortium-actions', riemissione.propostaId, (p) => ({ certificateId: p.certificateIds[0], nuovoWallet: p.nuovoWallet }));
await finche('recovery COMPLETATA', async () => (await statoRecovery()).stato === 'COMPLETATA');
await api('GET', '/certificates', { token: token.studente, atteso: 401 });
token.studente = await accedi(nuovoWallet);
await api('GET', `/certificates/${diB.certificateId}/download`, { token: token.studente });
passo("UC-05: wallet cambiato solo dopo l'ultima riemissione, compresa quella del Consorzio");

// ---- UC-06 ----
const { richieste } = await api('POST', '/gdpr', { token: token.studente, atteso: 201, corpo: { asserzioneSpid: creaAsserzione(persona), ambito: { tipo: 'TUTTI' } } });
assert.equal(richieste.length, 2);
const richiestaA = richieste.find((r) => r.enteId !== enteB.id);
const daCancellare = await api('POST', `/gdpr/${richiestaA.richiestaId}/approve`, { token: token.A, corpo: { operatoreId: 'MAT-0042' } });
assert.equal(daCancellare.certificateIds.length, 3); // anche il REVOKED
const txBurn = await contratto.A.burnForGDPR(daCancellare.certificateIds);
await api('POST', `/gdpr/${richiestaA.richiestaId}/tx`, { token: token.A, corpo: { txHash: txBurn.hash } });
await finche('GDPR ateneo A completata', async () => (await api('GET', `/gdpr/${richiestaA.richiestaId}`, { token: token.A })).stato === 'COMPLETATA');
const [cancellazione] = (await api('GET', '/consortium-actions?stato=PENDING', { token: token.garante1 })).elementi;
await votaInDue('/consortium-actions', cancellazione.propostaId, (p) => ({ certificateIds: p.certificateIds }));
await finche('GDPR ateneo B completata', async () => (await api('GET', '/gdpr', { token: token.garante1 })).elementi[0].stato === 'COMPLETATA');
const cancellato = await api('GET', `/certificates/${primo.certificateId}`, { token: token.A });
assert.deepEqual([cancellato.stato, cancellato.titoloStudio, cancellato.titolare, cancellato.txHash], ['BURNED_GDPR', null, null, null]);
await api('GET', '/certificates', { token: token.studente, atteso: 401 });
await api('GET', `/students?cf=${persona.codiceFiscale}`, { token: token.A, atteso: 404 });
passo('UC-06: dati cancellati e account eliminato');

console.log('\nPROVA COMPLETA SUPERATA');
rete.destroy();
