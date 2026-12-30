// Rotte di UC-11 (§5.3), montate su /api/registration.
import { Router } from 'express';
import { z } from 'zod';
import { valida } from '../middleware/valida.js';
import * as registrazioneService from '../services/registrazioneService.js';
import { schemaDataIso, schemaFirma, schemaIndirizzo } from '../utils/formati.js';

export const rotteRegistration = Router();

rotteRegistration.post('/verify-identity', valida({ body: z.object({ asserzioneSpid: z.string().min(1) }) }), async (req, res) => {
  res.json(await registrazioneService.verificaIdentita(req.validati.body.asserzioneSpid));
});

rotteRegistration.post(
  '/associate-wallet',
  valida({
    body: z.object({
      asserzioneSpid: z.string().min(1),
      walletAddress: schemaIndirizzo,
      emessoIl: schemaDataIso,
      firmaPossesso: schemaFirma,
    }),
  }),
  async (req, res) => {
    res.status(201).json(await registrazioneService.associaWallet(req.validati.body));
  }
);
