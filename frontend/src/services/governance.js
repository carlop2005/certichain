// Firme EIP-712 dei Garanti (§4.5). Domini e tipi arrivano da shared/eip712.json.
import { getAddress } from 'ethers';
import { CHAIN_ID, EIP712, deployment } from '../config.js';
import { firmaDati } from './metamask.js';

const dominio = { ...EIP712.governance.domain, chainId: CHAIN_ID, verifyingContract: deployment.MultiSigGovernance };
const inSecondi = (data) => (data ? Math.floor(Date.parse(data) / 1000) : 0);

/**
 * Dati che il Garante firma: stessi campi e stesso ordine che Backend e contratto ricostruiscono.
 * @param {object} proposta come restituita dalle API (§5.4, §5.5)
 * @param {boolean} favorevole
 */
export function datiVoto(proposta, favorevole) {
  const specifici = {
    ACCREDITAMENTO: () => ({ ente: getAddress(proposta.ente.walletAddress), denominazioneUfficiale: proposta.ente.denominazioneUfficiale }),
    REVOCA_ENTE: () => ({ ente: getAddress(proposta.ente.walletAddress), dataCompromissione: inSecondi(proposta.dataCompromissione) }),
    RIEMISSIONE_SBT: () => ({ certificateId: proposta.certificateIds[0], nuovoWallet: getAddress(proposta.nuovoWallet) }),
    CANCELLAZIONE_GDPR: () => ({ certificateIds: proposta.certificateIds }),
  };
  return {
    dominio,
    tipi: EIP712.governance.types[proposta.tipoAzione],
    messaggio: {
      propostaId: proposta.propostaId,
      tipoAzione: proposta.tipoAzione,
      ...specifici[proposta.tipoAzione](),
      scadenza: proposta.scadenzaFirma,
      favorevole,
    },
  };
}

export const firmaVoto = (proposta, favorevole, wallet) => firmaDati(datiVoto(proposta, favorevole), wallet);
