// Rotte di UC-02 (§5.4), montate su /api/revocation.
import { Router } from 'express';
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';
import * as governanceService from '../services/governanceService.js';
import { schemaDataIso, schemaFirma, schemaId32Byte } from '../utils/formati.js';
import { aggiungiRotteProposte } from './proposte.js';

export const rotteRevocation = Router();

const base = {
  propostaId: schemaId32Byte,
  enteId: z.uuid(),
  motivazione: z.string().trim().min(1).max(2000),
  scadenzaFirma: z.number().int().positive(),
  firmaEIP712: schemaFirma,
};
const dataCompromissione = schemaDataIso
  .transform((valore) => new Date(valore))
  .refine((data) => data.getMilliseconds() === 0, 'senza millisecondi: on-chain si salvano i secondi')
  .refine((data) => data <= new Date(), 'non può essere nel futuro')
  .refine((data) => data.getTime() > 0, 'data non valida');

const proposta = z.discriminatedUnion('causa', [
  z.object({ causa: z.literal('PERDITA_REQUISITI'), dataCompromissione: z.null().optional(), ...base }),
  z.object({ causa: z.literal('COMPROMISSIONE_CHIAVI'), dataCompromissione, ...base }),
]);

rotteRevocation.post('/', autentica, richiediRuolo('GARANTE'), valida({ body: proposta }), async (req, res) => {
  res.status(201).json(await governanceService.proponiRevoca(req.utente, req.validati.body));
});

aggiungiRotteProposte(rotteRevocation, ['REVOCA_ENTE']);
