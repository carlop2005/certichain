import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ISpidProvider } from '../interfaces/ISpidProvider.js';
import { ErroreApi } from '../utils/errori.js';
import { schemaCodiceFiscale } from '../utils/formati.js';

const schema = z.object({
  jti: z.string().min(1).max(64),
  codiceFiscale: schemaCodiceFiscale,
  nome: z.string().trim().min(1),
  cognome: z.string().trim().min(1),
  livello: z.literal('SpidL2'),
});

/** ISpidProvider → asserzioni firmate ES256 dal provider simulato (§1.3). Usa solo la chiave pubblica. */
export class SpidMockProvider extends ISpidProvider {
  #chiavePubblica;

  constructor({ chiavePubblica }) {
    super();
    this.#chiavePubblica = chiavePubblica;
  }

  async validaAsserzione(asserzione) {
    try {
      const contenuto = jwt.verify(asserzione, this.#chiavePubblica, {
        algorithms: ['ES256'],
        issuer: 'certichain-spid-mock',
        audience: 'certichain-backend',
        maxAge: '15m',
      });
      const { jti, codiceFiscale, nome, cognome } = schema.parse(contenuto);
      return { codiceFiscale, nome, cognome, jti };
    } catch {
      throw new ErroreApi(401, 'ASSERZIONE_NON_VALIDA', "L'identità SPID/CIE non è valida o è scaduta: ripeti l'accesso.");
    }
  }
}
