import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { INotificatore } from '../interfaces/INotificatore.js';

/** INotificatore → un file di testo per ogni PEC simulata (§1.3). */
export class NotificatoreSuFile extends INotificatore {
  #cartella;

  constructor({ cartella }) {
    super();
    this.#cartella = cartella;
  }

  async invia({ destinatario, oggetto, testo }) {
    const adesso = new Date().toISOString();
    const nome = `${adesso.replace(/[:.]/g, '-')}_${randomUUID()}.txt`;
    await mkdir(this.#cartella, { recursive: true });
    await writeFile(
      path.join(this.#cartella, nome),
      `SIMULAZIONE - non è una PEC reale\nData: ${adesso}\nA: ${destinatario}\nOggetto: ${oggetto}\n\n${testo}\n`
    );
  }
}
