// Applicazione Express senza avvio del server, così i test possono importarla.
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { gestoreErrori, rottaInesistente } from './middleware/errori.js';
import { rotteAccreditation } from './routes/accreditation.js';
import { rotteAuth } from './routes/auth.js';
import { rotteCertificates } from './routes/certificates.js';
import { rotteConsortiumActions } from './routes/consortiumActions.js';
import { rotteGdpr } from './routes/gdpr.js';
import { rotteHealth } from './routes/health.js';
import { rotteIssuers } from './routes/issuers.js';
import { rotteRecovery } from './routes/recovery.js';
import { rotteRegistration } from './routes/registration.js';
import { rotteRevocation } from './routes/revocation.js';
import { rotteStudents } from './routes/students.js';
import { ErroreApi } from './utils/errori.js';

export function creaApp() {
  const app = express();

  // In produzione davanti c'è nginx: senza questa riga tutti gli utenti avrebbero lo stesso IP
  // e condividerebbero lo stesso limite di richieste.
  if (env.NODE_ENV === 'production') app.set('trust proxy', 1);

  app.use(tracciaRichiesta);
  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_URL }));

  // I limiti vengono prima della lettura del body: una richiesta bloccata non costa lavoro.
  app.use('/api', limite(100));
  app.use('/api/auth', limite(10));
  app.use(express.json());

  app.use('/api/health', rotteHealth);
  app.use('/api/auth', rotteAuth);
  app.use('/api/registration', rotteRegistration);
  app.use('/api/accreditation', rotteAccreditation);
  app.use('/api/revocation', rotteRevocation);
  app.use('/api/consortium-actions', rotteConsortiumActions);
  app.use('/api/issuers', rotteIssuers);
  app.use('/api/students', rotteStudents);
  app.use('/api/certificates', rotteCertificates);
  app.use('/api/recovery', rotteRecovery);
  app.use('/api/gdpr', rotteGdpr);

  app.use(rottaInesistente);
  app.use(gestoreErrori);
  return app;
}

/** Limite di richieste al minuto per indirizzo IP (§5.1). */
function limite(richiesteAlMinuto) {
  return rateLimit({
    windowMs: 60_000,
    limit: richiesteAlMinuto,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => {
      throw new ErroreApi(429, 'TROPPE_RICHIESTE', 'Troppe richieste: attendi un minuto e riprova.');
    },
  });
}

/** Assegna il requestId e registra l'esito. Il path va nel log SENZA query: può contenere il codice fiscale (§6.7). */
function tracciaRichiesta(req, res, next) {
  const inizio = performance.now();
  const path = req.path; // letto subito: dentro i router Express lo modifica
  req.requestId = randomUUID();
  res.on('finish', () => {
    logger.info(
      { requestId: req.requestId, metodo: req.method, path, stato: res.statusCode, ms: Math.round(performance.now() - inizio) },
      'Richiesta'
    );
  });
  next();
}
