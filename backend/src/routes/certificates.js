// Rotte di UC-03, UC-04 e UC-07 (§5.6), montate su /api/certificates.
import { Router } from 'express';
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { caricaPdf } from '../middleware/caricaPdf.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';
import * as certificatoService from '../services/certificatoService.js';
import {
  schemaCausaAnnullamento, schemaId32Byte, schemaIndirizzo, schemaOperatoreId, schemaTxHash,
} from '../utils/formati.js';

export const rotteCertificates = Router();

const issuer = [autentica, richiediRuolo('ISSUER')];
const params = z.object({ id: schemaId32Byte });
const conTx = valida({ params, body: z.object({ txHash: schemaTxHash }) });
const conCausa = valida({ params, body: z.object({ causa: schemaCausaAnnullamento }) });

const preparazione = z.object({
  titolareId: z.uuid(),
  studentWallet: schemaIndirizzo,
  titoloStudio: z.string().trim().min(1).max(300),
  dataConseguimento: z.iso.date(),
  operatoreId: schemaOperatoreId,
  // In un modulo multipart un campo non compilato arriva come stringa vuota.
  previousCertificateId: z.preprocess((valore) => valore || undefined, schemaId32Byte.optional()),
});

rotteCertificates.post('/prepare', issuer, caricaPdf, valida({ body: preparazione }), async (req, res) => {
  res.status(201).json(await certificatoService.prepara(req.utente, req.validati.body, req.file.buffer));
});
rotteCertificates.post('/:id/tx', issuer, conTx, async (req, res) => {
  res.json(await certificatoService.registraTxEmissione(req.utente, req.validati.params.id, req.validati.body.txHash));
});
rotteCertificates.post('/:id/rollback', issuer, conCausa, async (req, res) => {
  res.json(await certificatoService.annullaEmissione(req.utente, req.validati.params.id, req.validati.body.causa));
});

rotteCertificates.get('/', autentica, richiediRuolo('ISSUER', 'TITOLARE'), async (req, res) => {
  res.json({ elementi: await certificatoService.elenca(req.utente) });
});
rotteCertificates.get('/:id', autentica, richiediRuolo('ISSUER', 'TITOLARE'), valida({ params }), async (req, res) => {
  res.json(await certificatoService.dettaglio(req.utente, req.validati.params.id));
});
rotteCertificates.get('/:id/audit', issuer, valida({ params }), async (req, res) => {
  res.json({ elementi: await certificatoService.elencaAudit(req.utente, req.validati.params.id) });
});

const revoca = z.object({ motivazione: z.string().trim().min(1).max(2000), operatoreId: schemaOperatoreId });
rotteCertificates.post('/:id/revoke', issuer, valida({ params, body: revoca }), async (req, res) => {
  res.status(201).json(await certificatoService.avviaRevoca(req.utente, req.validati.params.id, req.validati.body));
});
rotteCertificates.post('/:id/revoke/tx', issuer, conTx, async (req, res) => {
  res.json(await certificatoService.registraTxRevoca(req.utente, req.validati.params.id, req.validati.body.txHash));
});
rotteCertificates.post('/:id/revoke/rollback', issuer, conCausa, async (req, res) => {
  res.json(await certificatoService.annullaRevoca(req.utente, req.validati.params.id, req.validati.body.causa));
});

rotteCertificates.get('/:id/download', autentica, richiediRuolo('TITOLARE'), valida({ params }), async (req, res) => {
  res.set('Cache-Control', 'no-store'); // contiene la chiave AES
  res.json(await certificatoService.scarica(req.utente, req.validati.params.id));
});
