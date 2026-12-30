// Rotte di UC-01 (§5.4), montate su /api/accreditation.
import { Router } from 'express';
import { z } from 'zod';
import { valida } from '../middleware/valida.js';
import * as governanceService from '../services/governanceService.js';
import { schemaDataIso, schemaFirma, schemaIndirizzo } from '../utils/formati.js';
import { aggiungiRotteProposte } from './proposte.js';

export const rotteAccreditation = Router();

const richiesta = z.object({
  denominazioneUfficiale: z.string().trim().min(1).max(200),
  // Niente virgole: ambito_cancellazione è un elenco di codici separati da virgola (§3.2).
  codiceAteneo: z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,19}$/, 'da 1 a 20 caratteri: lettere maiuscole, cifre, punto, trattino'),
  contattoIstituzionale: z.email().max(254),
  walletAddress: schemaIndirizzo,
  emessoIl: schemaDataIso,
  firmaPossesso: schemaFirma,
});

rotteAccreditation.post('/', valida({ body: richiesta }), async (req, res) => {
  res.status(201).json(await governanceService.richiediAccreditamento(req.validati.body));
});

aggiungiRotteProposte(rotteAccreditation, ['ACCREDITAMENTO']);
