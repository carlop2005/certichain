// Operazioni sui byte del PDF: pagina di verifica con QR, impronta, cifratura (§6.2 e §6.3).
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import QRCode from 'qrcode';
import { env } from '../config/env.js';
import { ErroreApi } from '../utils/errori.js';

const A4 = [595.28, 841.89];
const LATO_QR = 300; // punti, bordo bianco compreso

export const pdfNonValido = (problema) =>
  new ErroreApi(400, 'PDF_NON_VALIDO', 'Il file non è un PDF utilizzabile.', [{ campo: 'pdf', problema }]);

/** Apre il PDF. Rifiuta i file che non sono PDF, quelli danneggiati e quelli protetti da password. */
export async function apriPdf(byte) {
  if (!byte?.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw pdfNonValido('il file non inizia con %PDF-');
  try {
    const documento = await PDFDocument.load(byte, { updateMetadata: false });
    documento.getPageCount(); // un file troncato può aprirsi e fallire solo qui
    return documento;
  } catch {
    throw pdfNonValido('file danneggiato o protetto da password');
  }
}

/**
 * Aggiunge in fondo la pagina di verifica. Dopo questa funzione i byte non devono più cambiare.
 * @returns {Promise<Buffer>}
 */
export async function aggiungiPaginaVerifica(documento, certificateId, salt) {
  const normale = await documento.embedFont(StandardFonts.Helvetica);
  const grassetto = await documento.embedFont(StandardFonts.HelveticaBold);
  const fisso = await documento.embedFont(StandardFonts.Courier);
  const link = `${env.PUBLIC_VERIFY_URL}#id=${certificateId}&s=${salt}`; // dopo "#": il browser non lo invia mai (D-15)
  const immagine = await documento.embedPng(await QRCode.toBuffer(link, { errorCorrectionLevel: 'M', margin: 4, width: 1200 }));

  const pagina = documento.addPage(A4);
  const centrato = (testo, y, font, size) =>
    pagina.drawText(testo, { x: (A4[0] - font.widthOfTextAtSize(testo, size)) / 2, y, size, font });

  centrato('Pagina di verifica CertiChain', 760, grassetto, 20);
  centrato('Inquadra il codice con la fotocamera oppure carica questo PDF nella pagina di verifica.', 730, normale, 10);
  pagina.drawImage(immagine, { x: (A4[0] - LATO_QR) / 2, y: 400, width: LATO_QR, height: LATO_QR });
  centrato('Per la verifica manuale:', 365, normale, 10);
  centrato('certificateId', 335, grassetto, 10);
  centrato(certificateId, 320, fisso, 10);
  centrato('Salt', 290, grassetto, 10);
  centrato(salt, 275, fisso, 10);
  return Buffer.from(await documento.save());
}

/** SHA-256(PDF ‖ 32 byte grezzi del Salt), D-02. */
export function calcolaSaltedHash(pdf, salt) {
  return `0x${createHash('sha256').update(pdf).update(Buffer.from(salt.slice(2), 'hex')).digest('hex')}`;
}

/** AES-256-GCM nel formato IV (12) ‖ testo cifrato ‖ tag (16), compatibile con Web Crypto. */
export function cifraPdf(pdf, chiave) {
  const iv = randomBytes(12);
  const cifrario = createCipheriv('aes-256-gcm', chiave, iv);
  return Buffer.concat([iv, cifrario.update(pdf), cifrario.final(), cifrario.getAuthTag()]);
}
