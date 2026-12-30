// Ricerca di uno studente per codice fiscale (§5.6), montata su /api/students.
import { Router } from 'express';
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';
import * as certificatoService from '../services/certificatoService.js';
import { schemaCodiceFiscale } from '../utils/formati.js';

export const rotteStudents = Router();

rotteStudents.get('/', autentica, richiediRuolo('ISSUER'), valida({ query: z.object({ cf: schemaCodiceFiscale }) }), async (req, res) => {
  res.json(await certificatoService.cercaStudente(req.validati.query.cf));
});
