import { getAddress } from 'ethers';
import { CONSORTIUM_CONFIG } from './accreditationService';
import { createHttpError, isNetworkError, safeReadJson } from './web3Service';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
const ISSUERS_STORAGE_KEY = 'certichain_active_issuers';
const UC01_STORAGE_KEY = 'certichain_uc01_proposals';
const REVOCATION_STORAGE_KEY = 'certichain_uc02_proposals';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

const INITIAL_ISSUERS = [
  {
    walletAteneo: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    denominazioneUfficiale: 'Università degli Studi di Bari Aldo Moro',
    codiceAteneo: '00802',
    contattoIstituzionale: 'rettorato@pec.uniba.it',
    stato: 'ACTIVE',
    dataAccreditamento: '2026-09-15T10:00:00.000Z',
    causaRevoca: null,
    dataCompromissione: null,
  },
  {
    walletAteneo: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
    denominazioneUfficiale: 'Università del Salento',
    codiceAteneo: '07501',
    contattoIstituzionale: 'amministrazione.centrale@cert-unile.it',
    stato: 'ACTIVE',
    dataAccreditamento: '2026-10-02T14:30:00.000Z',
    causaRevoca: null,
    dataCompromissione: null,
  },
];

function getStoredIssuers() {
  try {
    const raw = localStorage.getItem(ISSUERS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(ISSUERS_STORAGE_KEY, JSON.stringify(INITIAL_ISSUERS));
      return INITIAL_ISSUERS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_ISSUERS;
  } catch {
    return INITIAL_ISSUERS;
  }
}

function saveStoredIssuers(issuers) {
  localStorage.setItem(ISSUERS_STORAGE_KEY, JSON.stringify(issuers));
}

function getStoredRevocations() {
  try {
    const raw = localStorage.getItem(REVOCATION_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredRevocations(proposals) {
  localStorage.setItem(REVOCATION_STORAGE_KEY, JSON.stringify(proposals));
}

export function getLocalIssuers() {
  const stored = getStoredIssuers();
  let uc01Proposals;
  try {
    const raw = localStorage.getItem(UC01_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    uc01Proposals = Array.isArray(parsed) ? parsed : [];
  } catch {
    uc01Proposals = [];
  }

  const updated = [...stored];
  let changed = false;

  for (const prop of uc01Proposals) {
    if (prop?.stato === 'EXECUTED' && prop?.walletAteneo) {
      let checksummed;
      try {
        checksummed = getAddress(prop.walletAteneo.toLowerCase());
      } catch {
        continue;
      }
      const exists = updated.some(
        (i) => i.walletAteneo.toLowerCase() === checksummed.toLowerCase()
      );
      if (!exists) {
        updated.push({
          walletAteneo: checksummed,
          denominazioneUfficiale: prop.denominazioneUfficiale,
          codiceAteneo: prop.codiceAteneo,
          contattoIstituzionale: prop.contattoIstituzionale,
          stato: 'ACTIVE',
          dataAccreditamento: new Date().toISOString(),
          causaRevoca: null,
          dataCompromissione: null,
        });
        changed = true;
      }
    }
  }

  if (changed) {
    saveStoredIssuers(updated);
  }
  return updated;
}

export async function fetchActiveIssuers(token) {
  try {
    const response = await fetch(`${API_BASE_URL}/issuers`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(data.message || 'Errore caricamento atenei.', response.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }
    return getLocalIssuers();
  }
}

export async function fetchRevocationProposals(token) {
  try {
    const response = await fetch(`${API_BASE_URL}/revocation`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(data.message || 'Errore caricamento proposte revoca.', response.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const proposals = getStoredRevocations().map((p) => {
      if (p.stato === 'PENDING' && new Date(p.dataScadenza).getTime() < Date.now()) {
        return { ...p, stato: 'REJECTED', motivoChiusura: 'Scadenza 1 mese senza quorum' };
      }
      return p;
    });
    saveStoredRevocations(proposals);
    return proposals;
  }
}

export async function submitRevocationProposal(payload, token) {
  const checksummedTarget = getAddress(payload.walletAteneo.toLowerCase());

  try {
    const response = await fetch(`${API_BASE_URL}/revocation`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ ...payload, walletAteneo: checksummedTarget }),
    });

    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(data.message || `Errore HTTP ${response.status}`, response.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const issuers = getLocalIssuers();
    const targetIssuer = issuers.find(
      (i) => i.walletAteneo.toLowerCase() === checksummedTarget.toLowerCase()
    );

    if (!targetIssuer) {
      throw createHttpError('Errore 404: ente emittente non trovato nel registro.', 404);
    }
    if (targetIssuer.stato !== 'ACTIVE') {
      throw createHttpError(`Errore 409: l’ente è già in stato ${targetIssuer.stato}.`, 409);
    }

    if (payload.causaRevoca === 'COMPROMISSIONE_CHIAVI') {
      const ms = payload.dataCompromissione ? new Date(payload.dataCompromissione).getTime() : NaN;
      if (Number.isNaN(ms) || ms > Date.now()) {
        throw createHttpError('Data di compromissione mancante o futura.', 400);
      }
    }

    const proposals = getStoredRevocations();
    const duplicate = proposals.find(
      (p) =>
        p.walletAteneo.toLowerCase() === checksummedTarget.toLowerCase() &&
        p.stato === 'PENDING'
    );
    if (duplicate) {
      throw createHttpError(
        `Errore 409: esiste già una proposta di revoca attiva (${duplicate.propostaId}) per questo ateneo.`,
        409
      );
    }

    const idCollision = proposals.some((p) => p.propostaId === payload.propostaId);
    if (idCollision) {
      throw createHttpError(
        `Errore 409: l’identificativo proposta ${payload.propostaId} esiste già. Riapri la procedura per generare una nuova firma EIP-712.`,
        409
      );
    }

    const now = Date.now();
    const newProposal = {
      propostaId: payload.propostaId,
      tipoAzione: 'REVOCA',
      walletAteneo: checksummedTarget,
      denominazioneUfficiale: targetIssuer.denominazioneUfficiale,
      codiceAteneo: targetIssuer.codiceAteneo,
      contattoIstituzionale: targetIssuer.contattoIstituzionale,
      causaRevoca: payload.causaRevoca,
      dataCompromissione: payload.dataCompromissione || null,
      motivazione: payload.motivazione.trim(),
      promotoreWallet: payload.walletGarante,
      stato: 'PENDING',
      sogliaQuorum: CONSORTIUM_CONFIG.quorumM,
      totaleGaranti: CONSORTIUM_CONFIG.totalGarantiN,
      dataCreazione: new Date(now).toISOString(),
      dataScadenza: new Date(payload.scadenza * 1000).toISOString(),
      firme: [
        {
          walletGarante: payload.walletGarante,
          votoFavorevole: true,
          firmaEIP712: payload.firmaEIP712,
          scadenzaFirma: payload.scadenza,
          timestampFirma: new Date(now).toISOString(),
          isPromotore: true,
        },
      ],
    };

    saveStoredRevocations([newProposal, ...proposals]);
    return newProposal;
  }
}

export async function submitRevocationVote(propostaId, votePayload, token) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/revocation/${encodeURIComponent(propostaId)}/vote`,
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

    const proposals = getStoredRevocations();
    const index = proposals.findIndex((p) => p.propostaId === propostaId);
    if (index === -1) throw new Error('Proposta di revoca non trovata.');

    const prop = proposals[index];
    if (prop.stato !== 'PENDING') {
      throw new Error(`La proposta è già chiusa in stato ${prop.stato}.`);
    }

    if (new Date(prop.dataScadenza).getTime() < Date.now()) {
      const expired = { ...prop, stato: 'REJECTED', motivoChiusura: 'Scadenza 1 mese senza quorum' };
      const nextList = [...proposals];
      nextList[index] = expired;
      saveStoredRevocations(nextList);
      throw new Error('Proposta di revoca scaduta: impossibile registrare nuovi voti.');
    }

    const alreadyVoted = prop.firme.some(
      (f) => f.walletGarante.toLowerCase() === votePayload.walletGarante.toLowerCase()
    );
    if (alreadyVoted) {
      throw new Error('Hai già registrato e firmato il tuo voto per questa proposta di revoca.');
    }

    const updatedFirme = [
      ...prop.firme,
      {
        walletGarante: votePayload.walletGarante,
        votoFavorevole: votePayload.votoFavorevole,
        firmaEIP712: votePayload.firmaEIP712,
        scadenzaFirma: votePayload.scadenza,
        timestampFirma: new Date().toISOString(),
        isPromotore: false,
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
    saveStoredRevocations(nextList);
    return updatedProposal;
  }
}

// UC-02: Permette ai Garanti di richiedere una nuova esecuzione del relayer
// quando la proposta di revoca resta in stato APPROVED per fallimento tx Multi-Sig.
export async function retryRevocationExecution(propostaId, token) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/revocation/${encodeURIComponent(propostaId)}/execute`,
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
        data.message || `Errore riesecuzione revoca on-chain (${response.status}).`,
        response.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const proposals = getStoredRevocations();
    const index = proposals.findIndex((p) => p.propostaId === propostaId);
    if (index === -1) throw new Error('Proposta di revoca non trovata.');

    const prop = proposals[index];
    if (prop.stato !== 'APPROVED') {
      throw new Error(`La proposta è in stato ${prop.stato}: riesecuzione consentita solo da APPROVED.`);
    }

    const issuers = getLocalIssuers().map((issuer) =>
      issuer.walletAteneo.toLowerCase() === prop.walletAteneo.toLowerCase()
        ? {
            ...issuer,
            stato: 'REVOKED',
            causaRevoca: prop.causaRevoca,
            dataCompromissione: prop.dataCompromissione,
            dataRevoca: new Date().toISOString(),
          }
        : issuer
    );
    saveStoredIssuers(issuers);

    const executedProposal = {
      ...prop,
      stato: 'EXECUTED',
      relayerError: null,
      dataEsecuzione: new Date().toISOString(),
    };

    const nextList = [...proposals];
    nextList[index] = executedProposal;
    saveStoredRevocations(nextList);
    return executedProposal;
  }
}

export function buildDefaultRevocationDeadlineUnix() {
  return Math.floor((Date.now() + THIRTY_DAYS_MS) / 1000);
}