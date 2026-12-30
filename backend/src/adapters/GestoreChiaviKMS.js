import { erroreSicuro, logger } from '../config/logger.js';
import { IKMS } from '../interfaces/IKMS.js';
import { servizioNonDisponibile } from '../utils/errori.js';

/** IKMS → container kms (§1.3). */
export class GestoreChiaviKMS extends IKMS {
  #url;
  #token;

  constructor({ url, token }) {
    super();
    this.#url = url.replace(/\/$/, '');
    this.#token = token;
  }

  async generaChiaveAES(certId) {
    const risposta = await this.#chiama('POST', '/keys', { certificateId: certId });
    return (await risposta.json()).keyId;
  }

  async recuperaChiaveAES(keyId) {
    const risposta = await this.#chiama('GET', `/keys/${encodeURIComponent(keyId)}`);
    const chiave = Buffer.from((await risposta.json()).chiave, 'base64');
    if (chiave.length !== 32) throw servizioNonDisponibile();
    return chiave;
  }

  async distruggiChiaveAES(keyId) {
    await this.#chiama('DELETE', `/keys/${encodeURIComponent(keyId)}`);
    return true;
  }

  async #chiama(method, percorso, corpo) {
    try {
      const risposta = await fetch(this.#url + percorso, {
        method,
        headers: { Authorization: `Bearer ${this.#token}`, ...(corpo && { 'Content-Type': 'application/json' }) },
        body: corpo && JSON.stringify(corpo),
        signal: AbortSignal.timeout(10_000),
      });
      if (!risposta.ok) throw new Error(`Il KMS ha risposto ${risposta.status}`);
      return risposta;
    } catch (errore) {
      logger.error({ errore: erroreSicuro(errore) }, 'KMS non disponibile');
      throw servizioNonDisponibile();
    }
  }
}
