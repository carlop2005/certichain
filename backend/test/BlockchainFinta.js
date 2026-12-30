// Blockchain in memoria per i test: applica le regole essenziali di §4.3 e registra gli stessi eventi.
// I contratti veri si provano con "npm run prova:completa".
import { randomBytes } from 'node:crypto';
import { ISmartContractCertiChain } from '../src/interfaces/ISmartContractCertiChain.js';

export class BlockchainFinta extends ISmartContractCertiChain {
  indirizzi = { CertiChain: `0x${'cc'.repeat(20)}`, MultiSigGovernance: '0x5fbdb2315678afecb367f032d93f642f64180aa3' };
  bloccoDeploy = 1;
  numeroBlocco = 1;
  timestamp = Math.floor(Date.now() / 1000);
  eventi = [];
  certificati = new Map();
  atenei = new Set();
  eseguite = new Set();
  transazioni = new Map();
  invii = []; // proposte ricevute dal relayer
  erroreInvio = null; // se valorizzato, ogni invio del relayer fallisce
  #ultimoToken = 0;

  constructor(garanti) {
    super();
    this.garanti = garanti;
  }

  async verificaRete() {}
  async configurazione() {
    return { sogliaQuorum: 2, garanti: this.garanti };
  }
  async ultimoBlocco() {
    return { numero: this.numeroBlocco, timestamp: this.timestamp };
  }
  async getStato(id) {
    return this.certificati.get(id)?.stato ?? 0;
  }
  async getCertificateOwner(id) {
    const c = this.certificati.get(id);
    return c && c.stato !== 3 ? c.wallet : null;
  }
  async getCertificato(id) {
    const { issuer, saltedHash, tokenId, timestamp } = this.certificati.get(id);
    return { issuer, saltedHash, tokenId, timestamp };
  }
  async enteAccreditato(wallet) {
    return this.atenei.has(wallet);
  }
  async propostaEseguita(id) {
    return this.eseguite.has(id);
  }
  async statoTransazione(tx) {
    return this.transazioni.get(tx) ?? 'SCONOSCIUTA';
  }
  async leggiEventi(da, a) {
    return this.eventi.filter((e) => e.blocco >= da && e.blocco <= a);
  }

  async eseguiProposta(proposta, firme) {
    this.invii.push({ propostaId: proposta.propostaId, firme });
    if (this.erroreInvio) throw new Error(this.erroreInvio);
    const { propostaId, walletEnte: ente } = proposta;
    this.eseguite.add(propostaId);
    const txHash = this.#evento('PropostaEseguita', { propostaId });
    if (proposta.tipoAzione === 'ACCREDITAMENTO') {
      this.atenei.add(ente);
      this.#evento('IssuerAccredited', { propostaId, ente }, txHash);
    } else if (proposta.tipoAzione === 'REVOCA_ENTE') {
      this.atenei.delete(ente);
      const dataCompromissione = proposta.dataCompromissione ? proposta.dataCompromissione.getTime() / 1000 : 0;
      this.#evento('IssuerRevoked', { propostaId, ente, dataCompromissione }, txHash);
    } else if (proposta.tipoAzione === 'RIEMISSIONE_SBT') this.riemetti(proposta.certificateIds[0], proposta.nuovoWallet, txHash);
    else this.brucia(proposta.certificateIds, txHash);
    return txHash;
  }

  // ---- Ciò che nel sistema vero fa MetaMask ----

  conia({ certificateId, studentWallet, saltedHash }, issuer) {
    const c = { stato: 1, issuer, wallet: studentWallet, saltedHash, tokenId: this.#nuovoToken(), timestamp: this.timestamp };
    this.certificati.set(certificateId, c);
    return this.#evento('CertificateIssued', { certificateId, issuer, studentWallet, tokenId: c.tokenId, saltedHash, timestamp: c.timestamp });
  }
  revoca(certificateId) {
    this.certificati.get(certificateId).stato = 2;
    return this.#evento('CertificateRevoked', { certificateId });
  }
  riemetti(certificateId, newWallet, tx) {
    const c = this.certificati.get(certificateId);
    const oldTokenId = c.tokenId;
    Object.assign(c, { wallet: newWallet, tokenId: this.#nuovoToken() });
    return this.#evento('SBTReissued', { certificateId, newWallet, oldTokenId, newTokenId: c.tokenId }, tx);
  }
  brucia(certificateIds, tx = nuovaTx()) {
    for (const certificateId of certificateIds) {
      this.certificati.get(certificateId).stato = 3;
      this.#evento('SBTBurned', { certificateId }, tx);
    }
    return tx;
  }
  /** Transazione che non cambia nulla: fallita, in attesa o sconosciuta. */
  transazione(stato) {
    const tx = nuovaTx();
    if (stato !== 'SCONOSCIUTA') this.transazioni.set(tx, stato);
    return tx;
  }

  #nuovoToken() {
    this.#ultimoToken += 1;
    return String(this.#ultimoToken);
  }
  #evento(nome, dati, txHash = nuovaTx()) {
    this.numeroBlocco += 1;
    this.transazioni.set(txHash, 'RIUSCITA');
    this.eventi.push({ nome, dati, txHash, blocco: this.numeroBlocco });
    return txHash;
  }
}

const nuovaTx = () => `0x${randomBytes(32).toString('hex')}`;
