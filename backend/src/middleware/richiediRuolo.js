import { ErroreApi } from '../utils/errori.js';

/** Da usare dopo autentica(). @param {...('GARANTE' | 'ISSUER' | 'TITOLARE')} ruoli */
export function richiediRuolo(...ruoli) {
  return (req, res, next) => {
    if (!ruoli.includes(req.utente.ruolo)) {
      throw new ErroreApi(403, 'RUOLO_NON_AUTORIZZATO', 'Il tuo profilo non può eseguire questa operazione.');
    }
    next();
  };
}
