// Archivio delle chiavi AES-256: un file per chiave, cifrato con la chiave principale (KMS_MASTER_KEY).
// REGOLA (§6.7): le chiavi non finiscono mai nei log.
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

const FORMATO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const LUNGHEZZA_IV = 12;
const LUNGHEZZA_TAG = 16;

/**
 * @param {{ cartella: string, chiavePrincipale: Buffer }} opzioni chiavePrincipale: 32 byte
 */
export function creaArchivio({ cartella, chiavePrincipale }) {
  // Il controllo del formato impedisce anche di uscire dalla cartella (es. "../../etc/passwd").
  const percorso = (keyId) => (FORMATO_ID.test(keyId) ? path.join(cartella, `${keyId}.key`) : null);

  /** Crea una chiave casuale e restituisce il suo identificativo. */
  async function genera() {
    const keyId = randomUUID();
    const iv = randomBytes(LUNGHEZZA_IV);
    const cifrario = createCipheriv('aes-256-gcm', chiavePrincipale, iv);
    cifrario.setAAD(Buffer.from(keyId)); // un file rinominato con un altro id non si apre
    const cifrata = Buffer.concat([iv, cifrario.update(randomBytes(32)), cifrario.final(), cifrario.getAuthTag()]);

    // Prima un file temporaneo, poi il nome definitivo: un'interruzione non lascia chiavi a metà.
    const provvisorio = path.join(cartella, `${keyId}.tmp`);
    await scriviSulDisco(provvisorio, 'wx', cifrata);
    await rename(provvisorio, percorso(keyId));
    return keyId;
  }

  /** @returns {Promise<Buffer | null>} i 32 byte della chiave, null se non esiste (più) */
  async function recupera(keyId) {
    const file = percorso(keyId);
    if (!file) return null;
    let dati;
    try {
      dati = await readFile(file);
    } catch (errore) {
      if (errore.code === 'ENOENT') return null;
      throw errore;
    }
    const decifrario = createDecipheriv('aes-256-gcm', chiavePrincipale, dati.subarray(0, LUNGHEZZA_IV));
    decifrario.setAAD(Buffer.from(keyId));
    decifrario.setAuthTag(dati.subarray(-LUNGHEZZA_TAG));
    return Buffer.concat([decifrario.update(dati.subarray(LUNGHEZZA_IV, -LUNGHEZZA_TAG)), decifrario.final()]);
  }

  /** Crypto-Shredding: sovrascrive il file con byte casuali e lo cancella. Si può ripetere senza errori. */
  async function distruggi(keyId) {
    const file = percorso(keyId);
    if (!file) return;
    try {
      await scriviSulDisco(file, 'r+', randomBytes(LUNGHEZZA_IV + 32 + LUNGHEZZA_TAG));
      await unlink(file);
    } catch (errore) {
      if (errore.code !== 'ENOENT') throw errore;
    }
  }

  return { genera, recupera, distruggi };
}

async function scriviSulDisco(file, modo, dati) {
  const aperto = await open(file, modo, 0o600);
  try {
    await aperto.write(dati, 0, dati.length, 0);
    await aperto.sync(); // davvero sul disco, non solo nella memoria del sistema
  } finally {
    await aperto.close();
  }
}
