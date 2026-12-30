// Le quattro rotte uguali per /accreditation, /revocation e /consortium-actions: lista, dettaglio, voto, esecuzione.
import { z } from 'zod';
import { autentica } from '../middleware/autentica.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';
import * as governanceService from '../services/governanceService.js';
import { schemaFirma, schemaId32Byte } from '../utils/formati.js';

const params = z.object({ id: schemaId32Byte });
const query = z.object({ stato: z.enum(['PENDING', 'APPROVED', 'EXECUTED', 'REJECTED']).optional() });
const voto = z.object({
  voto: z.enum(['APPROVE', 'REJECT']),
  firmaEIP712: schemaFirma,
  motivazione: z.string().trim().max(2000).optional(),
});

/** @param {import('express').Router} router @param {string[]} tipi valori di tipoAzione gestiti da queste rotte */
export function aggiungiRotteProposte(router, tipi) {
  const garante = [autentica, richiediRuolo('GARANTE')];

  router.get('/', garante, valida({ query }), async (req, res) => {
    res.json({ elementi: await governanceService.elenca(tipi, req.validati.query.stato, req.utente) });
  });
  router.get('/:id', garante, valida({ params }), async (req, res) => {
    res.json(await governanceService.dettaglio(tipi, req.validati.params.id, req.utente));
  });
  router.post('/:id/vote', garante, valida({ params, body: voto }), async (req, res) => {
    const { params: { id: propostaId }, body } = req.validati;
    res.json(await governanceService.vota({ propostaId, tipi, garante: req.utente, ...body }));
  });
  router.post('/:id/execute', garante, valida({ params }), async (req, res) => {
    res.json(await governanceService.riesegui(tipi, req.validati.params.id));
  });
}
