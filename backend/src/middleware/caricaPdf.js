import multer from 'multer';
import { env } from '../config/env.js';
import { pdfNonValido } from '../services/pdfService.js';
import { ErroreApi } from '../utils/errori.js';

const ricevi = multer({
  storage: multer.memoryStorage(), // il PDF in chiaro non tocca mai il disco
  limits: { fileSize: env.MAX_PDF_MB * 1024 * 1024, files: 1, fields: 20, fieldSize: 10_000 },
}).single('pdf');

/** Legge il multipart/form-data di POST /certificates/prepare: file in req.file, campi in req.body. */
export function caricaPdf(req, res, next) {
  ricevi(req, res, (errore) => {
    if (errore?.code === 'LIMIT_FILE_SIZE') return next(pdfNonValido(`supera ${env.MAX_PDF_MB} MB`));
    if (errore) return next(new ErroreApi(400, 'VALIDAZIONE', 'Il modulo inviato non è valido: serve multipart/form-data con il campo "pdf".'));
    return next(req.file ? undefined : pdfNonValido('file mancante'));
  });
}
