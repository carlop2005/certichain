// Rotte di UC-05 (§5.7), montate su /api/recovery.
import { Router } from 'express';
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';
import * as recoveryService from '../services/recoveryService.js';
import {
  schemaCausaAnnullamento, schemaDataIso, schemaFirma, schemaId32Byte, schemaIndirizzo, schemaOperatoreId, schemaTxHash,
} from '../utils/formati.js';

export const rotteRecovery = Router();

const issuer = [autentica, richiediRuolo('ISSUER')];
const lettura = [autentica, richiediRuolo('ISSUER', 'GARANTE')];
const asserzioneSpid = z.string().min(1);
const params = z.object({ id: z.uuid() });
const paramsCertificato = params.extend({ certificateId: schemaId32Byte });

const apertura = z.object({
  asserzioneSpid,
  nuovoWallet: schemaIndirizzo,
  emessoIl: schemaDataIso,
  firmaNuovoWallet: schemaFirma,
});

rotteRecovery.post('/', valida({ body: apertura }), async (req, res) => {
  res.status(201).json(await recoveryService.apri(req.validati.body));
});
rotteRecovery.post('/status', valida({ body: z.object({ asserzioneSpid }) }), async (req, res) => {
  res.json(await recoveryService.stato(req.validati.body.asserzioneSpid));
});

rotteRecovery.get('/', lettura, async (req, res) => {
  res.json({ elementi: await recoveryService.elenca(req.utente) });
});
rotteRecovery.get('/:id', lettura, valida({ params }), async (req, res) => {
  res.json(await recoveryService.dettaglio(req.utente, req.validati.params.id));
});

rotteRecovery.post('/:id/approve', issuer, valida({ params, body: z.object({ operatoreId: schemaOperatoreId }) }), async (req, res) => {
  res.json(await recoveryService.approva(req.utente, req.validati.params.id, req.validati.body.operatoreId));
});
rotteRecovery.post(
  '/:id/certificates/:certificateId/tx',
  issuer,
  valida({ params: paramsCertificato, body: z.object({ txHash: schemaTxHash }) }),
  async (req, res) => {
    const { params: { id, certificateId }, body } = req.validati;
    res.json(await recoveryService.registraTx(req.utente, id, certificateId, body.txHash));
  }
);
rotteRecovery.post(
  '/:id/certificates/:certificateId/failure',
  issuer,
  valida({ params: paramsCertificato, body: z.object({ causa: schemaCausaAnnullamento }) }),
  async (req, res) => {
    const { id, certificateId } = req.validati.params;
    res.json(await recoveryService.registraFallimento(req.utente, id, certificateId));
  }
);
