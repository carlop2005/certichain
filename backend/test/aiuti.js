// Ambiente comune dei test: database vuoto, servizi finti, blockchain in memoria e scorciatoie per le API.
import { rm } from 'node:fs/promises';
import { Wallet } from 'ethers';
import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import { creaAsserzione } from '../scripts/asserzione-prova.js';
import { avviaServiziFinti } from '../scripts/servizi-finti.js';
import { creaApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { provider } from '../src/config/provider.js';
import { chiudiPool, query } from '../src/db/pool.js';
import { leggiEventi } from '../src/jobs/lettoreEventi.js';
import { eseguiRimozioni } from '../src/services/rimozioneService.js';
import { datiGovernance } from '../src/utils/eip712.js';
import { costruisciMessaggioPossesso } from '../src/utils/messaggi.js';
import { BlockchainFinta } from './BlockchainFinta.js';
import { CARTELLA_PROVA } from './databaseProva.js';

export const GARANTI = Array.from({ length: 3 }, () => Wallet.createRandom());
export const basso = (wallet) => wallet.address.toLowerCase();
export const MARIO = { codiceFiscale: 'RSSMRA00A01H703X', nome: 'Mario', cognome: 'Rossi' };

/** Stato condiviso, rinnovato prima di ogni test. */
export const ambiente = { app: null, chain: null, servizi: null };

export function preparaAmbiente() {
  beforeAll(async () => {
    ambiente.servizi = await avviaServiziFinti({ portaKms: 14200, portaCluster: 19094, portaIpfs: 15001, tokenKms: env.KMS_API_TOKEN });
  });
  beforeEach(async () => {
    await eseguiRimozioni().catch(() => {}); // aspetta un eventuale giro lasciato in corso dal test precedente
    await query('TRUNCATE utente, certificato, asserzione_spid_usata, rimozione_pendente, sincronizzazione_blockchain CASCADE');
    await rm(env.PEC_OUTBOX_DIR, { recursive: true, force: true });
    ambiente.servizi.chiavi.clear();
    ambiente.servizi.file.clear();
    Object.assign(ambiente.servizi.guasti, { kms: false, ipfs: false });
    ambiente.chain = provider.blockchain = new BlockchainFinta(GARANTI.map(basso));
    ambiente.app = creaApp();
    for (const garante of GARANTI) {
      const id = await inserisciUtente(garante, 'GARANTE');
      await query("INSERT INTO membro_garante VALUES ($1, 'Garante di prova', 'garante@esempio.it')", [id]);
    }
  });
  afterAll(async () => {
    await eseguiRimozioni().catch(() => {});
    await ambiente.servizi.chiudi();
    await chiudiPool();
  });
}

async function inserisciUtente(wallet, ruolo, attivo = true) {
  const { rows } = await query('INSERT INTO utente (wallet_address, ruolo, attivo) VALUES ($1, $2, $3) RETURNING id', [basso(wallet), ruolo, attivo]);
  return rows[0].id;
}

/** JWT emesso direttamente: il login ha già i suoi test in auth.test.js. */
const creaToken = (id, ruolo, wallet) =>
  jwt.sign({ ruolo, walletAddress: basso(wallet) }, env.JWT_SECRET, { subject: id, expiresIn: '2h' });

export async function tokenGarante(indice = 0) {
  const { rows } = await query('SELECT id FROM utente WHERE wallet_address = $1', [basso(GARANTI[indice])]);
  return creaToken(rows[0].id, 'GARANTE', GARANTI[indice]);
}

/** Ateneo già accreditato nel database e on-chain. */
export async function creaAteneo(codice = 'UNISA') {
  const wallet = Wallet.createRandom();
  const id = await inserisciUtente(wallet, 'ISSUER');
  await query("INSERT INTO ente_emittente VALUES ($1, $2, $3, $4, 'ISSUER')", [id, `Università ${codice}`, codice, `${codice.toLowerCase()}@pec.esempio.it`]);
  ambiente.chain.atenei.add(basso(wallet));
  return { id, wallet, codice, token: creaToken(id, 'ISSUER', wallet) };
}

export const asserzione = (persona = MARIO, opzioni = {}) => creaAsserzione(persona, { cartella: CARTELLA_PROVA, ...opzioni });

export async function provaPossesso(operazione, wallet, riferimento, emessoIl = new Date().toISOString()) {
  const testo = costruisciMessaggioPossesso({ operazione, walletAddress: wallet.address, riferimento, emessoIl });
  return { emessoIl, firma: await wallet.signMessage(testo) };
}

export async function creaStudente(persona = MARIO) {
  const wallet = Wallet.createRandom();
  const asserzioneSpid = asserzione(persona);
  const { emessoIl, firma } = await provaPossesso('REGISTRAZIONE', wallet, jwt.decode(asserzioneSpid).jti);
  const { titolareId } = await api('POST', '/registration/associate-wallet', {
    atteso: 201,
    corpo: { asserzioneSpid, walletAddress: wallet.address, emessoIl, firmaPossesso: firma },
  });
  return { id: titolareId, wallet, token: creaToken(titolareId, 'TITOLARE', wallet) };
}

/** Chiama l'API e controlla lo stato; se "codice" è indicato, controlla anche l'errore nel formato unico. */
export async function api(metodo, percorso, { token, corpo, atteso = 200, codice } = {}) {
  let richiesta = request(ambiente.app)[metodo.toLowerCase()](`/api${percorso}`);
  if (token) richiesta = richiesta.set('Authorization', `Bearer ${token}`);
  const { status, body } = await (corpo ? richiesta.send(corpo) : richiesta);
  if (codice) {
    expect(body).toEqual({ errore: { codice, messaggio: expect.any(String), dettagli: expect.any(Array), requestId: expect.any(String) } });
  }
  expect(status, JSON.stringify(body)).toBe(atteso);
  return body;
}

export async function pdfDiProva() {
  const documento = await PDFDocument.create();
  documento.addPage().drawText('Diploma di prova');
  return Buffer.from(await documento.save());
}

export async function prepara(ateneo, studente, { campi = {}, pdf, atteso = 201, codice } = {}) {
  const richiesta = request(ambiente.app).post('/api/certificates/prepare').set('Authorization', `Bearer ${ateneo.token}`);
  const dati = {
    titolareId: studente.id, studentWallet: studente.wallet.address, titoloStudio: 'Laurea in Informatica',
    dataConseguimento: '2026-10-15', operatoreId: 'MAT-0042', previousCertificateId: '', ...campi,
  };
  for (const [nome, valore] of Object.entries(dati)) richiesta.field(nome, valore);
  const { status, body } = await richiesta.attach('pdf', pdf ?? (await pdfDiProva()), 'diploma.pdf');
  expect(status, JSON.stringify(body)).toBe(atteso);
  if (codice) expect(body.errore.codice).toBe(codice);
  return body;
}

/** Emissione completa: prepare, conio on-chain e lettura dell'evento. */
export async function emetti(ateneo, studente, campi) {
  const preparato = await prepara(ateneo, studente, { campi });
  ambiente.chain.conia(preparato, basso(ateneo.wallet));
  await leggiEventi();
  return preparato.certificateId;
}

export function firmaProposta(garante, proposta, favorevole = true) {
  const { dominio, tipi, messaggio } = datiGovernance(
    {
      ...proposta,
      walletEnte: proposta.ente.walletAddress,
      denominazioneUfficiale: proposta.ente.denominazioneUfficiale,
      dataCompromissione: proposta.dataCompromissione && new Date(proposta.dataCompromissione),
    },
    favorevole
  );
  return garante.signTypedData(dominio, tipi, messaggio);
}

export async function vota(rotta, propostaId, indice, voto = 'APPROVE', { motivazione, ...opzioni } = {}) {
  const token = await tokenGarante(indice);
  const proposta = await api('GET', `${rotta}/${propostaId}`, { token });
  const firmaEIP712 = await firmaProposta(GARANTI[indice], proposta, voto === 'APPROVE');
  return api('POST', `${rotta}/${propostaId}/vote`, { token, corpo: { voto, firmaEIP712, motivazione }, ...opzioni });
}

/** Due voti favorevoli, invio del relayer e lettura degli eventi. */
export async function approvaEdEsegui(rotta, propostaId) {
  await vota(rotta, propostaId, 0);
  await vota(rotta, propostaId, 1);
  await attendiInvio(propostaId);
  await leggiEventi();
}

/** Il relayer parte in sottofondo dopo il voto: si aspetta che abbia finito. */
export async function attendiInvio(propostaId, quanti = 1) {
  await expect.poll(() => ambiente.chain.invii.filter((i) => i.propostaId === propostaId).length).toBe(quanti);
}

export async function proponiRevoca(ateneo, { indice = 0, sovrascrivi = {}, ...opzioni } = {}) {
  const propostaId = `0x${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')}`;
  const scadenzaFirma = Math.floor(Date.now() / 1000) + 45 * 24 * 3600;
  const corpo = {
    propostaId, enteId: ateneo.id, motivazione: 'Chiavi rubate', causa: 'COMPROMISSIONE_CHIAVI',
    dataCompromissione: '2026-01-01T00:00:00.000Z', scadenzaFirma, ...sovrascrivi,
  };
  const ente = { walletAddress: basso(ateneo.wallet) };
  corpo.firmaEIP712 ??= await firmaProposta(GARANTI[indice], { ...corpo, tipoAzione: 'REVOCA_ENTE', ente });
  return api('POST', '/revocation', { token: await tokenGarante(indice), corpo, atteso: 201, ...opzioni });
}

export async function revocaAteneo(ateneo) {
  const { propostaId } = await proponiRevoca(ateneo);
  await vota('/revocation', propostaId, 1);
  await attendiInvio(propostaId);
  await leggiEventi();
}

export async function apriRecovery(nuovo, { persona = MARIO, chiFirma = nuovo, ...opzioni } = {}) {
  const asserzioneSpid = asserzione(persona);
  const { emessoIl } = await provaPossesso('RECOVERY', nuovo, jwt.decode(asserzioneSpid).jti);
  const testo = costruisciMessaggioPossesso({ operazione: 'RECOVERY', walletAddress: nuovo.address, riferimento: jwt.decode(asserzioneSpid).jti, emessoIl });
  const corpo = { asserzioneSpid, nuovoWallet: nuovo.address, emessoIl, firmaNuovoWallet: await chiFirma.signMessage(testo) };
  return api('POST', '/recovery', { corpo, atteso: 201, ...opzioni });
}
