// Rotte di UC-06 (§5.8), montate su /api/gdpr.
import { Router } from 'express';
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';
import * as gdprService from '../services/gdprService.js';
import { schemaCausaAnnullamento, schemaOperatoreId, schemaTxHash } from '../utils/formati.js';

export const rotteGdpr = Router();

const issuer = [autentica, richiediRuolo('ISSUER')];
const lettura = [autentica, richiediRuolo('TITOLARE', 'ISSUER', 'GARANTE')];
const params = z.object({ id: z.uuid() });

const apertura = z.object({
  asserzioneSpid: z.string().min(1),
  ambito: z.discriminatedUnion('tipo', [
    z.object({ tipo: z.literal('TUTTI') }),
    z.object({ tipo: z.literal('ATENEI'), enteIds: z.array(z.uuid()).min(1).max(20) }),
  ]),
});
const rifiuto = z.object({ motivazione: z.string().trim().max(2000).optional(), operatoreId: schemaOperatoreId });

rotteGdpr.post('/', autentica, richiediRuolo('TITOLARE'), valida({ body: apertura }), async (req, res) => {
  res.status(201).json(await gdprService.apri(req.utente, req.validati.body));
});
rotteGdpr.get('/', lettura, async (req, res) => {
  res.json({ elementi: await gdprService.elenca(req.utente) });
});
rotteGdpr.get('/:id', lettura, valida({ params }), async (req, res) => {
  res.json(await gdprService.dettaglio(req.utente, req.validati.params.id));
});

rotteGdpr.post('/:id/approve', issuer, valida({ params, body: z.object({ operatoreId: schemaOperatoreId }) }), async (req, res) => {
  res.json(await gdprService.approva(req.utente, req.validati.params.id, req.validati.body.operatoreId));
});
rotteGdpr.post('/:id/reject', issuer, valida({ params, body: rifiuto }), async (req, res) => {
  res.json(await gdprService.rifiuta(req.utente, req.validati.params.id, req.validati.body));
});
rotteGdpr.post('/:id/tx', issuer, valida({ params, body: z.object({ txHash: schemaTxHash }) }), async (req, res) => {
  res.json(await gdprService.registraTx(req.utente, req.validati.params.id, req.validati.body.txHash));
});
rotteGdpr.post('/:id/failure', issuer, valida({ params, body: z.object({ causa: schemaCausaAnnullamento }) }), async (req, res) => {
  res.json(await gdprService.registraFallimento(req.utente, req.validati.params.id));
});
