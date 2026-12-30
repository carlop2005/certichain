// Elenco degli atenei per i Garanti (§5.4), montato su /api/issuers.
import { Router } from 'express';
import { z } from 'zod';
import * as enti from '../db/repositories/enteRepository.js';
import { autentica } from '../middleware/autentica.js';
import { richiediRuolo } from '../middleware/richiediRuolo.js';
import { valida } from '../middleware/valida.js';

export const rotteIssuers = Router();

const query = z.object({ stato: z.enum(['PENDING', 'ISSUER', 'REVOKED']).optional() });

rotteIssuers.get('/', autentica, richiediRuolo('GARANTE'), valida({ query }), async (req, res) => {
  const elementi = (await enti.elenca(req.validati.query.stato)).map(
    ({ id, denominazioneUfficiale, codiceAteneo, walletAddress, statoAccreditamento, dataCompromissioneChiavi }) => ({
      id, denominazioneUfficiale, codiceAteneo, walletAddress, statoAccreditamento, dataCompromissioneChiavi,
    })
  );
  res.json({ elementi });
});
