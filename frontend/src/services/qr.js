// Lettura locale del QR nell'ultima pagina del PDF (UC-09). Il file non viene mai inviato a nessuno.
import jsQR from 'jsqr';
// La versione "legacy" funziona anche sui browser meno recenti (RNF-8).
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import urlWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { leggiLink } from './linkVerifica.js';

GlobalWorkerOptions.workerSrc = urlWorker;
const SCALE = [2, 3, 1.25]; // se il QR non si legge a una dimensione, si prova con un'altra

/**
 * @param {Uint8Array} pdf
 * @returns {Promise<{ id: string, salt: string } | null>} null se il QR manca o non è di CertiChain
 */
export async function leggiQrDalPdf(pdf) {
  const caricamento = getDocument({ data: pdf.slice() }); // copia: pdf.js svuota l'array che riceve
  try {
    const documento = await caricamento.promise;
    const pagina = await documento.getPage(documento.numPages);
    for (const scale of SCALE) {
      const viewport = pagina.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const contesto = canvas.getContext('2d', { willReadFrequently: true });
      await pagina.render({ canvas, canvasContext: contesto, viewport }).promise;
      const immagine = contesto.getImageData(0, 0, canvas.width, canvas.height);
      const trovato = leggiLink(jsQR(immagine.data, immagine.width, immagine.height)?.data);
      if (trovato) return trovato;
    }
    return null;
  } catch {
    return null; // PDF danneggiato o protetto: l'utente può inserire i codici a mano
  } finally {
    await caricamento.destroy();
  }
}
