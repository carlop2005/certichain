// Rotte di UC-12 (§5.2), montate su /api/auth.
import { Router } from 'express';
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { valida } from '../middleware/valida.js';
import * as authService from '../services/authService.js';
import { schemaFirma, schemaIndirizzo } from '../utils/formati.js';

export const rotteAuth = Router();

rotteAuth.post('/nonce', valida({ body: z.object({ walletAddress: schemaIndirizzo }) }), async (req, res) => {
  res.json(await authService.richiediNonce(req.validati.body.walletAddress));
});

rotteAuth.post(
  '/login',
  valida({ body: z.object({ walletAddress: schemaIndirizzo, signature: schemaFirma }) }),
  async (req, res) => {
    res.json(await authService.login(req.validati.body));
  }
);

rotteAuth.get('/me', autentica, (req, res) => {
  res.json(authService.profilo(req.utente));
});
