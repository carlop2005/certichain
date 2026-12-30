// Azioni del Consorzio al posto di un ateneo REVOKED (§5.5), montate su /api/consortium-actions.
import { Router } from 'express';
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';
import * as governanceService from '../services/governanceService.js';
import { aggiungiRotteProposte } from './proposte.js';

export const rotteConsortiumActions = Router();

const azione = z.object({ tipoAzione: z.enum(governanceService.TIPI_CONSORZIO), richiestaId: z.uuid(), enteId: z.uuid() });

rotteConsortiumActions.post('/', autentica, richiediRuolo('GARANTE'), valida({ body: azione }), async (req, res) => {
  res.status(201).json(await governanceService.riapriAzione(req.validati.body, req.utente));
});

aggiungiRotteProposte(rotteConsortiumActions, governanceService.TIPI_CONSORZIO);
