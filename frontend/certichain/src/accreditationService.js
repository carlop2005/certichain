import { getAddress } from 'ethers';
import { createHttpError, isNetworkError, safeReadJson } from './web3Service';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
const STORAGE_KEY = 'certichain_uc01_proposals';
const ISSUERS_STORAGE_KEY = 'certichain_active_issuers';

export const CONSORTIUM_CONFIG = {
  quorumM: 3,
  totalGarantiN: 5,
};

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

const INITIAL_MOCK_PROPOSALS = [
  {
    propostaId: 'PROP-2026-001',
    tipoAzione: 'ACCREDITAMENTO',
    denominazioneUfficiale: 'Politecnico di Bari',
    codiceAteneo: '00801',
    contattoIstituzionale: 'rettorato@pec.poliba.it',
    walletAteneo: '0x9A2f8E41c09B34D2187aE65c12B890F34d1141B8',
    stato: 'PENDING',
    sogliaQuorum: CONSORTIUM_CONFIG.quorumM,
    totaleGaranti: CONSORTIUM_CONFIG.totalGarantiN,
    dataCreazione: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    dataScadenza: new Date(Date.now() + 28 * 24 * 60 * 60 * 1000).toISOString(),
    firme: [
      {
        walletGarante: '0x1111111111111111111111111111111111111111',
        votoFavorevole: true,
        firmaEIP712: '0xmock_sig_garante_1',
        timestampFirma: new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString(),
      },
      {
        walletGarante: '0x2222222222222222222222222222222222222222',
        votoFavorevole: true,
        firmaEIP712: '0xmock_sig_garante_2',
        timestampFirma: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
      },
    ],
  },
];

function getLocalProposals() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_MOCK_PROPOSALS));
      return INITIAL_MOCK_PROPOSALS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_MOCK_PROPOSALS;
  } catch {
    return INITIAL_MOCK_PROPOSALS;
  }
}

function saveLocalProposals(proposals) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(proposals));
}

function nextProposalId(proposals) {
  const year = new Date().getFullYear();
  const prefix = `PROP-${year}-`;
  const maxSeq = proposals.reduce((max, p) => {
    if (typeof p?.propostaId === 'string' && p.propostaId.startsWith(prefix)) {
      const n = Number.parseInt(p.propostaId.slice(prefix.length), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }
    return max;
  }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export async function submitAccreditationRequest(payload) {
  const checksummedWallet = getAddress(payload.walletAteneo);

  try {
    const response = await fetch(`${API_BASE_URL}/accreditation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, walletAteneo: checksummedWallet }),
    });

    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || `Errore HTTP ${response.status}: richiesta rifiutata.`,
        response.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const proposals = getLocalProposals();
    const normalizedWallet = checksummedWallet.toLowerCase();

    let revokedInRegistry;
    try {
      const rawIssuers = localStorage.getItem(ISSUERS_STORAGE_KEY);
      const issuers = rawIssuers ? JSON.parse(rawIssuers) : [];
      revokedInRegistry =
        Array.isArray(issuers) &&
        issuers.some(
          (i) => i.walletAteneo?.toLowerCase() === normalizedWallet && i.stato === 'REVOKED'
        );
    } catch {
      revokedInRegistry = false;
    }

    const revoked =
      revokedInRegistry ||
      proposals.some(
        (p) => p.walletAteneo?.toLowerCase() === normalizedWallet && p.stato === 'REVOKED'
      );
    if (revoked) {
      throw createHttpError(
        'Errore 403: wallet in stato REVOKED. Presentare una nuova richiesta con un nuovo wallet istituzionale.',
        403
      );
    }

    const duplicate = proposals.find(
      (p) =>
        p.walletAteneo?.toLowerCase() === normalizedWallet &&
        ['PENDING', 'APPROVED', 'EXECUTED'].includes(p.stato)
    );
    if (duplicate) {
      throw createHttpError(
        `Errore 409: esiste già una pratica (${duplicate.propostaId}) in stato ${duplicate.stato} per questo wallet.`,
        409
      );
    }

    const now = Date.now();
    const newProposal = {
      propostaId: nextProposalId(proposals),
      tipoAzione: 'ACCREDITAMENTO',
      denominazioneUfficiale: payload.denominazioneUfficiale.trim(),
      codiceAteneo: payload.codiceAteneo.trim().toUpperCase(),
      contattoIstituzionale: payload.contattoIstituzionale.trim().toLowerCase(),
      walletAteneo: checksummedWallet,
      firmaPossesso: payload.firmaPossesso,
      stato: 'PENDING',
      sogliaQuorum: CONSORTIUM_CONFIG.quorumM,
      totaleGaranti: CONSORTIUM_CONFIG.totalGarantiN,
      dataCreazione: new Date(now).toISOString(),
      dataScadenza: new Date(now + THIRTY_DAYS_MS).toISOString(),
      firme: [],
    };

    saveLocalProposals([newProposal, ...proposals]);
    return newProposal;
  }
}

export async function fetchAccreditationProposals(token) {
  try {
    const response = await fetch(`${API_BASE_URL}/accreditation`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(data.message || 'Errore caricamento proposte.', response.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const proposals = getLocalProposals().map((p) => {
      if (p.stato === 'PENDING' && new Date(p.dataScadenza).getTime() < Date.now()) {
        return { ...p, stato: 'REJECTED', motivoChiusura: 'Scadenza 1 mese senza quorum' };
      }
      return p;
    });
    saveLocalProposals(proposals);
    return proposals;
  }
}

export async function submitGuarantorVote(propostaId, votePayload, token) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/accreditation/${encodeURIComponent(propostaId)}/vote`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(votePayload),
      }
    );

    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(data.message || `Errore HTTP ${response.status}`, response.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const proposals = getLocalProposals();
    const index = proposals.findIndex((p) => p.propostaId === propostaId);
    if (index === -1) throw new Error('Proposta non trovata.');

    const prop = proposals[index];
    if (prop.stato !== 'PENDING') {
      throw new Error(`La proposta è già chiusa in stato ${prop.stato}.`);
    }

    if (new Date(prop.dataScadenza).getTime() < Date.now()) {
      const expired = { ...prop, stato: 'REJECTED', motivoChiusura: 'Scadenza 1 mese senza quorum' };
      const nextList = [...proposals];
      nextList[index] = expired;
      saveLocalProposals(nextList);
      throw new Error('Proposta scaduta: impossibile registrare nuovi voti.');
    }

    const alreadyVoted = prop.firme.some(
      (f) => f.walletGarante.toLowerCase() === votePayload.walletGarante.toLowerCase()
    );
    if (alreadyVoted) {
      throw new Error('Hai già espresso e firmato il tuo voto per questa proposta.');
    }

    const updatedFirme = [
      ...prop.firme,
      {
        walletGarante: votePayload.walletGarante,
        votoFavorevole: votePayload.votoFavorevole,
        firmaEIP712: votePayload.firmaEIP712,
        scadenzaFirma: votePayload.scadenza,
        timestampFirma: new Date().toISOString(),
      },
    ];

    const approvals = updatedFirme.filter((f) => f.votoFavorevole).length;
    const rejections = updatedFirme.filter((f) => !f.votoFavorevole).length;
    const maxRejectionsAllowed = prop.totaleGaranti - prop.sogliaQuorum + 1;

    let nuovoStato = 'PENDING';
    if (approvals >= prop.sogliaQuorum) {
      nuovoStato = 'APPROVED';
    } else if (rejections >= maxRejectionsAllowed) {
      nuovoStato = 'REJECTED';
    }

    const updatedProposal = {
      ...prop,
      firme: updatedFirme,
      stato: nuovoStato,
      relayerError: null,
    };

    const nextList = [...proposals];
    nextList[index] = updatedProposal;
    saveLocalProposals(nextList);
    return updatedProposal;
  }
}

// UC-01: Permette ai Garanti di richiedere una nuova esecuzione del relayer
// quando la proposta resta in stato APPROVED per fallimento della transazione Multi-Sig.
export async function retryAccreditationExecution(propostaId, token) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/accreditation/${encodeURIComponent(propostaId)}/execute`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      }
    );
    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || `Errore riesecuzione on-chain (${response.status}).`,
        response.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const proposals = getLocalProposals();
    const index = proposals.findIndex((p) => p.propostaId === propostaId);
    if (index === -1) throw new Error('Proposta non trovata.');

    const prop = proposals[index];
    if (prop.stato !== 'APPROVED') {
      throw new Error(`La proposta è in stato ${prop.stato}: riesecuzione consentita solo da APPROVED.`);
    }

    const executedProposal = {
      ...prop,
      stato: 'EXECUTED',
      relayerError: null,
      dataEsecuzione: new Date().toISOString(),
    };

    const nextList = [...proposals];
    nextList[index] = executedProposal;
    saveLocalProposals(nextList);
    return executedProposal;
  }
}