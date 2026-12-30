// Firme EIP-712 dei Garanti (§4.5). Domini e tipi arrivano da shared/eip712.json.
import { Signature, getAddress, verifyTypedData } from 'ethers';
import { env } from '../config/env.js';
import { provider } from '../config/provider.js';
import { leggiShared } from '../config/shared.js';

const { governance } = leggiShared('eip712.json');

/**
 * Dati che il Garante firma. L'ordine e i valori devono coincidere con quelli ricostruiti dal contratto.
 * @param {object} proposta come restituita da propostaRepository
 * @param {boolean} favorevole
 */
export function datiGovernance(proposta, favorevole) {
  const specifici = {
    ACCREDITAMENTO: () => ({ ente: getAddress(proposta.walletEnte), denominazioneUfficiale: proposta.denominazioneUfficiale }),
    REVOCA_ENTE: () => ({
      ente: getAddress(proposta.walletEnte),
      dataCompromissione: proposta.dataCompromissione ? proposta.dataCompromissione.getTime() / 1000 : 0,
    }),
    RIEMISSIONE_SBT: () => ({ certificateId: proposta.certificateIds[0], nuovoWallet: getAddress(proposta.nuovoWallet) }),
    CANCELLAZIONE_GDPR: () => ({ certificateIds: proposta.certificateIds }),
  };
  return {
    dominio: {
      ...governance.domain,
      chainId: env.CHAIN_ID,
      verifyingContract: getAddress(provider.blockchain.indirizzi.MultiSigGovernance),
    },
    tipi: governance.types[proposta.tipoAzione],
    messaggio: {
      propostaId: proposta.propostaId,
      tipoAzione: proposta.tipoAzione,
      ...specifici[proposta.tipoAzione](),
      scadenza: proposta.scadenzaFirma,
      favorevole,
    },
  };
}

/**
 * Verifica che la firma sia del wallet indicato.
 * @returns {string | null} la firma nella forma accettata da OpenZeppelin (v = 27 o 28), oppure null
 */
export function verificaFirmaGovernance(proposta, favorevole, firma, walletAddress) {
  try {
    const { dominio, tipi, messaggio } = datiGovernance(proposta, favorevole);
    const normalizzata = Signature.from(firma).serialized;
    return verifyTypedData(dominio, tipi, messaggio, normalizzata).toLowerCase() === walletAddress ? normalizzata : null;
  } catch {
    return null;
  }
}
