import { Contract, FetchRequest, JsonRpcProvider, Network, Wallet, getAddress, isError } from 'ethers';
import { erroreSicuro, logger } from '../config/logger.js';
import { ISmartContractCertiChain } from '../interfaces/ISmartContractCertiChain.js';
import { ErroreRete, servizioNonDisponibile } from '../utils/errori.js';

const EVENTI = {
  CertiChain: ['CertificateIssued', 'CertificateRevoked', 'SBTReissued', 'SBTBurned'],
  MultiSigGovernance: ['PropostaEseguita', 'IssuerAccredited', 'IssuerRevoked'],
};

/** Letture on-chain e transazioni del relayer (D-18). Ethers restituisce BigInt: qui si convertono subito. */
export class SmartContractAdapter extends ISmartContractCertiChain {
  #chainId;
  #provider;
  #certiChain;
  #multiSig;
  #configurazione;
  #coda = Promise.resolve(); // le transazioni partono una alla volta, altrimenti userebbero lo stesso nonce

  /**
   * @param {{ rpcUrl: string, chiaveRelayer: string, abi: { CertiChain: object[], MultiSigGovernance: object[] },
   *           deployment: { chainId: number, CertiChain: string, MultiSigGovernance: string, deployBlock: number } }} dati
   */
  constructor({ rpcUrl, chiaveRelayer, abi, deployment }) {
    super();
    const richiesta = new FetchRequest(rpcUrl);
    richiesta.timeout = 10_000;
    this.#chainId = deployment.chainId;
    // Con la rete dichiarata Ethers non resta in attesa infinita se il nodo è spento; la verifica è in verificaRete().
    const rete = Network.from(deployment.chainId);
    this.#provider = new JsonRpcProvider(richiesta, rete, { staticNetwork: rete, cacheTimeout: -1 });

    this.#certiChain = new Contract(deployment.CertiChain, abi.CertiChain, this.#provider);
    // Gli errori di CertiChain arrivano anche attraverso il Multi-Sig: si aggiungono per poterli leggere.
    const errori = abi.CertiChain.filter(({ type }) => type === 'error');
    this.#multiSig = new Contract(
      deployment.MultiSigGovernance,
      [...abi.MultiSigGovernance, ...errori],
      new Wallet(chiaveRelayer, this.#provider)
    );
    this.bloccoDeploy = deployment.deployBlock;
    this.indirizzi = {
      CertiChain: deployment.CertiChain.toLowerCase(),
      MultiSigGovernance: deployment.MultiSigGovernance.toLowerCase(),
    };
  }

  async verificaRete() {
    const chainId = Number(await this.#leggi(() => this.#provider.send('eth_chainId', [])));
    if (chainId !== this.#chainId) {
      throw new ErroreRete(`Il nodo RPC è sulla rete ${chainId}, il Backend è configurato per ${this.#chainId}.`);
    }
    for (const [nome, indirizzo] of Object.entries(this.indirizzi)) {
      if ((await this.#leggi(() => this.#provider.getCode(indirizzo))) === '0x') {
        throw new ErroreRete(`Il contratto ${nome} non esiste all'indirizzo ${indirizzo}: eseguire prima il deploy.`);
      }
    }
  }

  async configurazione() {
    this.#configurazione ??= await this.#leggi(async () => ({
      sogliaQuorum: Number(await this.#multiSig.sogliaQuorum()),
      garanti: (await this.#multiSig.getGaranti()).map((indirizzo) => indirizzo.toLowerCase()),
    }));
    return this.#configurazione;
  }

  async ultimoBlocco() {
    const blocco = await this.#leggi(() => this.#provider.getBlock('latest'));
    return { numero: blocco.number, timestamp: blocco.timestamp };
  }

  async getStato(certificateId) {
    return Number(await this.#leggi(() => this.#certiChain.getStato(certificateId)));
  }

  async getCertificateOwner(certificateId) {
    try {
      return (await this.#leggi(() => this.#certiChain.getCertificateOwner(certificateId))).toLowerCase();
    } catch (errore) {
      if (isError(errore, 'CALL_EXCEPTION')) return null;
      throw errore;
    }
  }

  async getCertificato(certificateId) {
    return this.#leggi(async () => {
      const dati = await this.#certiChain.getCertificateData(certificateId);
      const tokenId = await this.#certiChain.getTokenId(certificateId);
      return {
        issuer: dati.issuerAddress.toLowerCase(),
        saltedHash: dati.onChainHash,
        tokenId: tokenId.toString(),
        timestamp: Number(dati.timestamp),
      };
    });
  }

  async enteAccreditato(walletAddress) {
    return (await this.#leggi(() => this.#certiChain.getEnte(walletAddress))).accreditato;
  }

  async propostaEseguita(propostaId) {
    return this.#leggi(() => this.#multiSig.propostaEseguita(propostaId));
  }

  async statoTransazione(txHash) {
    return this.#leggi(async () => {
      const ricevuta = await this.#provider.getTransactionReceipt(txHash);
      if (ricevuta) return ricevuta.status === 1 ? 'RIUSCITA' : 'FALLITA';
      return (await this.#provider.getTransaction(txHash)) ? 'IN_ATTESA' : 'SCONOSCIUTA';
    });
  }

  async leggiEventi(daBlocco, aBlocco) {
    const contratti = [
      [this.#certiChain, EVENTI.CertiChain],
      [this.#multiSig, EVENTI.MultiSigGovernance],
    ];
    const gruppi = await this.#leggi(() =>
      Promise.all(
        contratti.map(async ([contratto, nomi]) =>
          (await contratto.queryFilter('*', daBlocco, aBlocco)).filter((log) => nomi.includes(log.eventName))
        )
      )
    );
    return gruppi
      .flat()
      .sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)
      .map((log) => ({ nome: log.eventName, dati: normalizza(log.args.toObject()), txHash: log.transactionHash }));
  }

  async eseguiProposta(proposta, firme) {
    const invio = this.#coda.then(() => this.#invia(proposta, firme));
    this.#coda = invio.catch(() => {});
    return invio;
  }

  async #invia({ propostaId, tipoAzione, walletEnte, denominazioneUfficiale, dataCompromissione, certificateIds, nuovoWallet, scadenzaFirma }, firme) {
    const chiamate = {
      ACCREDITAMENTO: () =>
        this.#multiSig.executeAccreditamento(propostaId, getAddress(walletEnte), denominazioneUfficiale, scadenzaFirma, firme),
      REVOCA_ENTE: () =>
        this.#multiSig.executeRevocaEnte(propostaId, getAddress(walletEnte), dataCompromissione ? dataCompromissione.getTime() / 1000 : 0, scadenzaFirma, firme),
      RIEMISSIONE_SBT: () =>
        this.#multiSig.executeBurnAndReissueSBT(propostaId, certificateIds[0], getAddress(nuovoWallet), scadenzaFirma, firme),
      CANCELLAZIONE_GDPR: () => this.#multiSig.executeBurnForGDPR(propostaId, certificateIds, scadenzaFirma, firme),
    };
    try {
      return (await chiamate[tipoAzione]()).hash;
    } catch (errore) {
      // Il messaggio finisce in "ultimoErrore": breve, senza indirizzi del nodo né dati della transazione.
      const revert = errore.data ? this.#multiSig.interface.parseError(errore.data)?.name : undefined;
      logger.warn({ propostaId, errore: { codice: errore.code, revert } }, 'Invio della proposta fallito');
      throw new Error(revert ? `Il contratto ha rifiutato la transazione: ${revert}` : `Invio non riuscito (${errore.code ?? errore.name})`);
    }
  }

  /** Un revert del contratto torna al chiamante; ogni altro errore significa che il nodo non risponde: 503. */
  async #leggi(operazione) {
    try {
      return await operazione();
    } catch (errore) {
      if (isError(errore, 'CALL_EXCEPTION')) throw errore;
      logger.error({ errore: erroreSicuro(errore) }, 'Nodo blockchain non raggiungibile');
      throw servizioNonDisponibile();
    }
  }
}

/** Indirizzi in minuscolo, uint64 in numero, tokenId in stringa decimale. */
function normalizza(argomenti) {
  return Object.fromEntries(
    Object.entries(argomenti).map(([nome, valore]) => {
      if (typeof valore === 'bigint') return [nome, /tokenId/i.test(nome) ? valore.toString() : Number(valore)];
      return [nome, /^0x[0-9a-fA-F]+$/.test(valore) ? valore.toLowerCase() : valore];
    })
  );
}
