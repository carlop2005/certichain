import { setTimeout as attendi } from 'node:timers/promises';
import { erroreSicuro, logger } from '../config/logger.js';
import { IStorageIPFS } from '../interfaces/IStorageIPFS.js';
import { servizioNonDisponibile } from '../utils/errori.js';

const TIMEOUT_MS = 15_000; // obbligatorio: su un CID assente IPFS resta in attesa per sempre
const TENTATIVI_UNPIN = 30; // uno al secondo

/** IStorageIPFS → cluster IPFS privato (§1.3). */
export class ClusterIPFSPrivato extends IStorageIPFS {
  #cluster;
  #nodi;

  constructor({ urlCluster, nodi }) {
    super();
    this.#cluster = urlCluster.replace(/\/$/, '');
    this.#nodi = nodi.map((nodo) => nodo.replace(/\/$/, ''));
  }

  async caricaFileCifrato(dati) {
    return this.#protetto(async () => {
      const modulo = new FormData();
      modulo.append('file', new Blob([dati]), 'file.enc');
      const parametri = 'cid-version=1&raw-leaves=true&replication-min=-1&replication-max=-1';
      const risposta = await chiama(`${this.#cluster}/add?${parametri}`, { method: 'POST', body: modulo });
      const ultimaRiga = (await risposta.text()).trim().split('\n').at(-1);
      const { cid } = JSON.parse(ultimaRiga);
      if (typeof cid !== 'string') throw new Error('Il cluster non ha restituito un CID');
      return cid;
    });
  }

  async scaricaFileCifrato(cid) {
    return this.#protetto(async () => {
      let ultimoErrore;
      for (const nodo of this.#nodi) {
        try {
          const risposta = await chiama(`${nodo}/api/v0/cat?arg=${encodeURIComponent(cid)}`, { method: 'POST' });
          return Buffer.from(await risposta.arrayBuffer());
        } catch (errore) {
          ultimoErrore = errore; // si riprova sul nodo successivo
        }
      }
      throw ultimoErrore;
    });
  }

  async rimuoviPinFile(cid) {
    return this.#protetto(async () => {
      const pin = `${this.#cluster}/pins/${encodeURIComponent(cid)}`;
      await chiama(pin, { method: 'DELETE' }, [404]); // 404: già rimosso in un tentativo precedente
      await this.#attendiUnpin(pin);
      await chiama(`${this.#cluster}/ipfs/gc?local=false`, { method: 'POST' });
      return true;
    });
  }

  async #attendiUnpin(pin) {
    for (let i = 0; i < TENTATIVI_UNPIN; i += 1) {
      const risposta = await chiama(pin, {}, [404]);
      if (risposta.status === 404) return;
      const { peer_map: peer = {} } = await risposta.json();
      if (Object.values(peer).every(({ status }) => status === 'unpinned')) return;
      await attendi(1000);
    }
    throw new Error('Un nodo del cluster non ha ancora rimosso il file');
  }

  // Nei log non deve finire il CID (§6.7): gli errori di chiama() non contengono l'indirizzo.
  async #protetto(operazione) {
    try {
      return await operazione();
    } catch (errore) {
      logger.error({ errore: erroreSicuro(errore) }, 'IPFS non disponibile');
      throw servizioNonDisponibile();
    }
  }
}

async function chiama(url, opzioni, statiAmmessi = []) {
  const risposta = await fetch(url, { ...opzioni, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!risposta.ok && !statiAmmessi.includes(risposta.status)) throw new Error(`IPFS ha risposto ${risposta.status}`);
  return risposta;
}
