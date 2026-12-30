import { utenteDaToken } from '../services/authService.js';

/** Richiede "Authorization: Bearer <JWT>" e mette l'utente, appena riletto dal database, in req.utente. */
export async function autentica(req, res, next) {
  const [, token] = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '') ?? [];
  req.utente = await utenteDaToken(token);
  next();
}
