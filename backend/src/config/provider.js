// Unico punto in cui si sceglie la classe concreta di ogni servizio esterno (§1.3).
// Il resto del codice usa solo "provider" e i metodi delle interfacce; i test sostituiscono provider.blockchain.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ClusterIPFSPrivato } from '../adapters/ClusterIPFSPrivato.js';
import { GestoreChiaviKMS } from '../adapters/GestoreChiaviKMS.js';
import { NotificatoreSuFile } from '../adapters/NotificatoreSuFile.js';
import { SmartContractAdapter } from '../adapters/SmartContractAdapter.js';
import { SpidMockProvider } from '../adapters/SpidMockProvider.js';
import { env } from './env.js';
import { leggiShared } from './shared.js';

const cartellaBackend = path.resolve(import.meta.dirname, '..', '..');

const creaKms = {
  locale: () => new GestoreChiaviKMS({ url: env.KMS_URL, token: env.KMS_API_TOKEN }),
};
const creaSpid = {
  // Un percorso relativo parte dalla cartella backend.
  mock: () => new SpidMockProvider({ chiavePubblica: readFileSync(path.resolve(cartellaBackend, env.SPID_PUBLIC_KEY_FILE)) }),
};
const creaNotificatore = {
  file: () => new NotificatoreSuFile({ cartella: path.resolve(cartellaBackend, env.PEC_OUTBOX_DIR) }),
};

/**
 * @type {{ kms: import('../interfaces/IKMS.js').IKMS, ipfs: import('../interfaces/IStorageIPFS.js').IStorageIPFS,
 *          spid: import('../interfaces/ISpidProvider.js').ISpidProvider,
 *          notificatore: import('../interfaces/INotificatore.js').INotificatore,
 *          blockchain: import('../interfaces/ISmartContractCertiChain.js').ISmartContractCertiChain }}
 */
export const provider = {
  kms: creaKms[env.KMS_PROVIDER](),
  ipfs: new ClusterIPFSPrivato({ urlCluster: env.IPFS_CLUSTER_URL, nodi: env.IPFS_NODES }),
  spid: creaSpid[env.SPID_PROVIDER](),
  notificatore: creaNotificatore[env.NOTIFICATORE](),
  blockchain: new SmartContractAdapter({
    rpcUrl: env.RPC_URL,
    chiaveRelayer: env.RELAYER_PRIVATE_KEY,
    deployment: leggiShared(`deployments/${env.CHAIN_ID}.json`),
    abi: { CertiChain: leggiShared('abi/CertiChain.json'), MultiSigGovernance: leggiShared('abi/MultiSigGovernance.json') },
  }),
};
