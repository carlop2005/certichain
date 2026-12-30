import { ErroreApi } from '../utils/errori.js';

/**
 * Applica gli schemi zod alla richiesta e mette i dati puliti in req.validati.
 * Le rotte leggono SOLO req.validati, mai direttamente req.body.
 * @param {{ body?: import('zod').ZodType, query?: import('zod').ZodType, params?: import('zod').ZodType }} schemi
 */
export function valida(schemi) {
  return (req, res, next) => {
    const validati = {};
    const dettagli = [];
    for (const [parte, schema] of Object.entries(schemi)) {
      const esito = schema.safeParse(req[parte] ?? {});
      if (esito.success) validati[parte] = esito.data;
      else dettagli.push(...esito.error.issues.map((e) => ({ campo: e.path.join('.'), problema: e.message })));
    }
    if (dettagli.length > 0) throw new ErroreApi(400, 'VALIDAZIONE', 'Alcuni dati non sono validi.', dettagli);
    req.validati = validati;
    next();
  };
}
