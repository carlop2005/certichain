// SOLO PROVE: legge il Salt stampato nella pagina di verifica, come farebbe chi lo copia a mano (UC-09).
import { PDFDocument, decodePDFRawStream } from 'pdf-lib';

/** @param {Buffer} pdf @returns {Promise<string>} */
export async function saltDalPdf(pdf) {
  const documento = await PDFDocument.load(pdf);
  const flussi = documento.getPages().at(-1).node.Contents();
  for (let i = 0; i < flussi.size(); i += 1) {
    const comandi = Buffer.from(decodePDFRawStream(flussi.lookup(i)).decode()).toString('latin1');
    // pdf-lib scrive ogni testo in esadecimale: <30783131…>
    const testi = [...comandi.matchAll(/<([0-9A-F]+)> Tj/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'));
    const posizione = testi.indexOf('Salt');
    if (posizione >= 0) return testi[posizione + 1];
  }
  throw new Error('Pagina di verifica non trovata');
}
