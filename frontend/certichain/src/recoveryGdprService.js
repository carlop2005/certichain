import { Contract, getAddress, keccak256, toUtf8Bytes } from 'ethers';
import {
  connectMetaMaskWallet,
  createHttpError,
  isMetaMaskAvailable,
  isNetworkError,
  mapMetaMaskError,
  safeReadJson,
} from './web3Service';
import { CONSORTIUM_CONFIG } from './accreditationService';
import { getLocalIssuers } from './revocationService';
import { getStoredCertificates, saveStoredCertificates } from './certificateService';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
const SBT_CONTRACT_ADDRESS =
  import.meta.env.VITE_SBT_CONTRACT_ADDRESS || '0x0000000000000000000000000000000000000002';

const RECOVERY_STORAGE_KEY = 'certichain_uc05_requests';
const GDPR_STORAGE_KEY = 'certichain_uc06_requests';

const CERTICHAIN_SBT_RECOVERY_GDPR_ABI = [
  'function burnAndReissueSBT(bytes32 certificateId, address newStudentWallet) external returns (uint256 newTokenId)',
  'function burnForGDPR(bytes32[] certificateIds) external',
  'event SBTReissued(bytes32 indexed certificateId, address indexed newStudentWallet, uint256 newTokenId)',
  'event SBTBurned(bytes32[] certificateIds, uint256 timestamp)',
];

function getStoredRecoveries() {
  try {
    const raw = localStorage.getItem(RECOVERY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredRecoveries(list) {
  localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(list));
}

function getStoredGdprRequests() {
  try {
    const raw = localStorage.getItem(GDPR_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredGdprRequests(list) {
  localStorage.setItem(GDPR_STORAGE_KEY, JSON.stringify(list));
}

function findMatchingIssuer(cert, issuers) {
  if (cert.issuerWallet) {
    const byWallet = issuers.find(
      (i) => i.walletAteneo?.toLowerCase() === cert.issuerWallet.toLowerCase()
    );
    if (byWallet) return byWallet;
  }
  return issuers.find(
    (i) => i.denominazioneUfficiale?.toLowerCase() === (cert.issuerName || '').toLowerCase()
  );
}

function generateUniqueId(prefix, existingIds) {
  const year = new Date().getFullYear();
  const used = new Set(existingIds);
  let candidate;
  do {
    candidate = `${prefix}-${year}-${Math.floor(100 + Math.random() * 900)}`;
  } while (used.has(candidate));
  return candidate;
}

/* ========================================================================== */
/* UC-05: RECOVERY WALLET STUDENTE                                            */
/* ========================================================================== */

export async function submitStudentWalletRecovery({
  spidAssertion,
  codiceFiscale,
  nome = '',
  cognome = '',
  newWalletAddress,
  signature,
}) {
  const normalizedCf = codiceFiscale.trim().toUpperCase();
  const checksummedNewWallet = getAddress(newWalletAddress);

  try {
    const res = await fetch(`${API_BASE_URL}/recovery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spidAssertion,
        codiceFiscale: normalizedCf,
        nome,
        cognome,
        newWalletAddress: checksummedNewWallet,
        signature,
      }),
    });

    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Richiesta di recovery rifiutata dal server.', res.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const allCerts = getStoredCertificates();
    const issuers = getLocalIssuers();
    const existingRecoveries = getStoredRecoveries();

    const walletInUse =
      allCerts.some(
        (c) =>
          c.stato === 'VALID' &&
          c.codiceFiscale !== normalizedCf &&
          c.studentWallet.toLowerCase() === checksummedNewWallet.toLowerCase()
      ) ||
      existingRecoveries.some(
        (r) =>
          r.codiceFiscale !== normalizedCf &&
          r.stato !== 'COMPLETED' &&
          r.newWalletAddress.toLowerCase() === checksummedNewWallet.toLowerCase()
      );

    if (walletInUse) {
      throw createHttpError(
        'Errore 409: il nuovo indirizzo wallet risulta già associato o prenotato da un altro Titolare.',
        409
      );
    }

    const validCerts = allCerts.filter(
      (c) => c.codiceFiscale === normalizedCf && c.stato === 'VALID'
    );
    if (validCerts.length === 0) {
      throw createHttpError(
        `Nessun certificato in stato VALID trovato per il Codice Fiscale ${normalizedCf}.`,
        404
      );
    }

    const sameAsCurrentWallet = validCerts.every(
      (c) => c.studentWallet.toLowerCase() === checksummedNewWallet.toLowerCase()
    );
    if (sameAsCurrentWallet) {
      throw createHttpError(
        'Il nuovo wallet coincide con il wallet attualmente associato ai tuoi certificati.',
        400
      );
    }

    const existingPending = existingRecoveries.find(
      (r) => r.codiceFiscale === normalizedCf && r.stato !== 'COMPLETED'
    );
    if (existingPending) {
      throw createHttpError(
        `Esiste già una richiesta di recovery aperta (${existingPending.recoveryId}) per questo Codice Fiscale.`,
        409
      );
    }

    const recoveryId = generateUniqueId(
      'REC',
      existingRecoveries.map((r) => r.recoveryId)
    );

    const items = validCerts.map((cert) => {
      const matchedIssuer = findMatchingIssuer(cert, issuers);
      const issuerStatus = matchedIssuer?.stato || 'ACTIVE';

      return {
        certificateId: cert.certificateId,
        titolo: cert.titolo,
        issuerName: cert.issuerName || matchedIssuer?.denominazioneUfficiale || 'Politecnico di Bari',
        issuerWallet: cert.issuerWallet || matchedIssuer?.walletAteneo || '0x9A2f8E41c09B34D2187aE65c12B890F34d1141B8',
        issuerStatus,
        oldWallet: cert.studentWallet,
        statoItem: 'PENDING',
        reissueTxHash: null,
        dataRiemissione: null,
        sogliaQuorum: CONSORTIUM_CONFIG.quorumM,
        totaleGaranti: CONSORTIUM_CONFIG.totalGarantiN,
        firmeMultiSig: [],
      };
    });

    const fallbackName = `${nome} ${cognome}`.trim();
    const newRecovery = {
      recoveryId,
      codiceFiscale: normalizedCf,
      studenteNome: validCerts[0].studenteNome || fallbackName || normalizedCf,
      oldWalletAddress: validCerts[0].studentWallet,
      newWalletAddress: checksummedNewWallet,
      firmaPossesso: signature,
      stato: 'PENDING',
      dataRichiesta: new Date().toISOString(),
      dataCompletamento: null,
      items,
    };

    saveStoredRecoveries([newRecovery, ...existingRecoveries]);
    return newRecovery;
  }
}

export async function fetchRecoveryRequests(token) {
  try {
    const res = await fetch(`${API_BASE_URL}/recovery`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Errore caricamento richieste recovery.', res.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }
    return getStoredRecoveries();
  }
}

async function executeBurnAndReissueOnChain({ certificateId, newStudentWallet, actorLabel }) {
  const certIdBytes32 = keccak256(toUtf8Bytes(certificateId));
  const targetWallet = getAddress(newStudentWallet);
  const isPlaceholderContract =
    SBT_CONTRACT_ADDRESS.toLowerCase() === '0x0000000000000000000000000000000000000002';

  if (isMetaMaskAvailable() && !isPlaceholderContract) {
    try {
      const { signer } = await connectMetaMaskWallet({ enforceNetwork: true });
      const contract = new Contract(SBT_CONTRACT_ADDRESS, CERTICHAIN_SBT_RECOVERY_GDPR_ABI, signer);
      const tx = await contract.burnAndReissueSBT(certIdBytes32, targetWallet);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error('Transazione burnAndReissueSBT fallita on-chain.');
      }
      return receipt.hash;
    } catch (err) {
      throw mapMetaMaskError(err);
    }
  }

  if (isMetaMaskAvailable()) {
    try {
      const { signer, address } = await connectMetaMaskWallet();
      const msg = [
        'CertiChain - Riemissione SBT per Recovery Wallet (UC-05)',
        `Attore Esecutore: ${actorLabel}`,
        `Certificato ID: ${certificateId}`,
        `Nuovo Wallet Destinatario: ${targetWallet}`,
        `Firmatario: ${address}`,
        `Timestamp: ${new Date().toISOString()}`,
      ].join('\n');
      const sig = await signer.signMessage(msg);
      return keccak256(toUtf8Bytes(sig));
    } catch (err) {
      throw mapMetaMaskError(err);
    }
  }

  await new Promise((r) => setTimeout(r, 700));
  return keccak256(toUtf8Bytes(`REISSUE_${certificateId}_${Date.now()}`));
}

function applyReissueLocalState(recoveryId, certificateId, reissueTxHash) {
  const recoveries = getStoredRecoveries();
  const rIdx = recoveries.findIndex((r) => r.recoveryId === recoveryId);
  if (rIdx === -1) throw new Error('Richiesta di recovery non trovata.');

  const recovery = recoveries[rIdx];
  const updatedItems = recovery.items.map((item) =>
    item.certificateId === certificateId
      ? {
          ...item,
          statoItem: 'REISSUED',
          reissueTxHash,
          dataRiemissione: new Date().toISOString(),
        }
      : item
  );

  const allDone = updatedItems.every((i) => i.statoItem === 'REISSUED' || i.statoItem === 'BURNED_GDPR');
  const updatedRecovery = {
    ...recovery,
    items: updatedItems,
    stato: allDone ? 'COMPLETED' : 'IN_PROGRESS',
    dataCompletamento: allDone ? new Date().toISOString() : null,
  };

  const nextRecoveries = [...recoveries];
  nextRecoveries[rIdx] = updatedRecovery;
  saveStoredRecoveries(nextRecoveries);

  const updatedCerts = getStoredCertificates().map((c) =>
    c.certificateId === certificateId
      ? {
          ...c,
          studentWallet: recovery.newWalletAddress,
          txHash: reissueTxHash,
        }
      : c
  );
  saveStoredCertificates(updatedCerts);

  return updatedRecovery;
}

export async function reportRecoveryTxFailure(recoveryId, certificateId, reason, token) {
  try {
    await fetch(`${API_BASE_URL}/recovery/${encodeURIComponent(recoveryId)}/failure`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ certificateId, reason }),
    });
  } catch {
    // Best-effort notification: la pratica resta aperta lato server
  }
}

export async function approveAndReissueByIssuer(recoveryId, certificateId, newStudentWallet, token) {
  let reissueTxHash;
  try {
    reissueTxHash = await executeBurnAndReissueOnChain({
      certificateId,
      newStudentWallet,
      actorLabel: 'Ente Emittente (ISSUER)',
    });
  } catch (err) {
    await reportRecoveryTxFailure(
      recoveryId,
      certificateId,
      err?.message || 'Transazione burnAndReissueSBT rifiutata o fallita',
      token
    );
    throw err;
  }

  try {
    const res = await fetch(
      `${API_BASE_URL}/recovery/${encodeURIComponent(recoveryId)}/reissue`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ certificateId, txHash: reissueTxHash }),
      }
    );
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(
        `${data.message || 'Errore conferma riemissione.'} (txHash già eseguita: ${reissueTxHash})`,
        res.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) throw err;
    return applyReissueLocalState(recoveryId, certificateId, reissueTxHash);
  }
}

export async function submitRecoveryMultiSigVote(
  recoveryId,
  certificateId,
  { walletGarante, firmaEIP712, scadenza },
  token
) {
  try {
    const res = await fetch(
      `${API_BASE_URL}/recovery/${encodeURIComponent(recoveryId)}/multisig-vote`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ certificateId, walletGarante, firmaEIP712, scadenza }),
      }
    );
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Errore voto Multi-Sig recovery.', res.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) throw err;

    const recoveries = getStoredRecoveries();
    const rIdx = recoveries.findIndex((r) => r.recoveryId === recoveryId);
    if (rIdx === -1) throw new Error('Richiesta recovery non trovata.');

    const recovery = recoveries[rIdx];
    const targetItem = recovery.items.find((i) => i.certificateId === certificateId);
    if (!targetItem) throw new Error('Certificato non trovato nella pratica di recovery.');

    if (targetItem.statoItem !== 'PENDING') {
      throw new Error(`Operazione non consentita: certificato già in stato ${targetItem.statoItem}.`);
    }

    const alreadySigned = targetItem.firmeMultiSig.some(
      (f) => f.walletGarante.toLowerCase() === walletGarante.toLowerCase()
    );
    if (alreadySigned) {
      throw new Error('Hai già firmato questa riemissione Multi-Sig.');
    }

    const nextFirme = [
      ...targetItem.firmeMultiSig,
      { walletGarante, firmaEIP712, timestamp: new Date().toISOString() },
    ];

    const updatedItems = recovery.items.map((item) =>
      item.certificateId === certificateId ? { ...item, firmeMultiSig: nextFirme } : item
    );

    const nextRecoveries = [...recoveries];
    nextRecoveries[rIdx] = { ...recovery, items: updatedItems };
    saveStoredRecoveries(nextRecoveries);

    if (nextFirme.length >= targetItem.sogliaQuorum) {
      const txHash = keccak256(
        toUtf8Bytes(`MULTISIG_RECOVERY_${recoveryId}_${certificateId}_${Date.now()}`)
      );
      return applyReissueLocalState(recoveryId, certificateId, txHash);
    }

    return nextRecoveries[rIdx];
  }
}

/* ========================================================================== */
/* UC-06: ESEGUI DIRITTO ALL'OBLIO (CRYPTO-SHREDDING GDPR - ART. 17)          */
/* ========================================================================== */

export async function submitGdprErasureRequest(
  { spidAssertion, codiceFiscale, studenteNome, walletAddress, scopeType, selectedCertificateIds },
  token
) {
  const normalizedCf = codiceFiscale.trim().toUpperCase();
  const safeSelectedIds = Array.isArray(selectedCertificateIds) ? selectedCertificateIds : [];

  try {
    const res = await fetch(`${API_BASE_URL}/gdpr/erasure`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        spidAssertion,
        codiceFiscale: normalizedCf,
        scopeType,
        selectedCertificateIds: safeSelectedIds,
      }),
    });
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Errore invio istanza GDPR.', res.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) throw err;

    const allCerts = getStoredCertificates();
    const issuers = getLocalIssuers();
    const userCerts = allCerts.filter((c) => c.codiceFiscale === normalizedCf);

    const targetCerts =
      scopeType === 'ALL_AND_ACCOUNT'
        ? userCerts
        : userCerts.filter((c) => safeSelectedIds.includes(c.certificateId));

    if (targetCerts.length === 0) {
      throw createHttpError('Seleziona almeno un certificato da sottoporre a cancellazione GDPR.', 400);
    }

    const existingGdpr = getStoredGdprRequests();
    const existingPending = existingGdpr.find(
      (g) => g.codiceFiscale === normalizedCf && g.stato === 'PENDING'
    );
    if (existingPending) {
      throw createHttpError(
        `Hai già un’istanza GDPR in istruttoria (${existingPending.gdprRequestId}).`,
        409
      );
    }

    const certEntries = targetCerts.map((c) => {
      const matched = findMatchingIssuer(c, issuers);
      return {
        certificateId: c.certificateId,
        titolo: c.titolo,
        ipfsCid: c.ipfsCid,
        issuerName: c.issuerName || matched?.denominazioneUfficiale || 'Politecnico di Bari',
        issuerWallet: c.issuerWallet || matched?.walletAteneo || null,
        issuerStatus: matched?.stato || 'ACTIVE',
      };
    });

    // Specifica UC-06: separa le istanze per ateneo così gli atenei ACTIVE vedono solo i propri
    // certificati e il Consorzio gestisce in Multi-Sig solo quelli degli atenei REVOKED.
    const groupsMap = new Map();
    for (const entry of certEntries) {
      const groupKey = `${entry.issuerStatus}:${(entry.issuerWallet || entry.issuerName).toLowerCase()}`;
      if (!groupsMap.has(groupKey)) {
        groupsMap.set(groupKey, {
          issuerName: entry.issuerName,
          issuerStatus: entry.issuerStatus,
          entries: [],
        });
      }
      groupsMap.get(groupKey).entries.push(entry);
    }

    const usedIds = existingGdpr.map((g) => g.gdprRequestId);
    const createdRequests = [];
    for (const group of groupsMap.values()) {
      const gdprRequestId = generateUniqueId('GDPR', usedIds);
      usedIds.push(gdprRequestId);
      createdRequests.push({
        gdprRequestId,
        codiceFiscale: normalizedCf,
        studenteNome: studenteNome || targetCerts[0].studenteNome || normalizedCf,
        walletAddress: walletAddress || targetCerts[0].studentWallet,
        scopeType,
        issuerName: group.issuerName,
        certificates: group.entries,
        issuerStatus: group.issuerStatus,
        stato: 'PENDING',
        dataRichiesta: new Date().toISOString(),
        dataChiusura: null,
        motivazioneRifiuto: null,
        burnTxHash: null,
        sogliaQuorum: CONSORTIUM_CONFIG.quorumM,
        totaleGaranti: CONSORTIUM_CONFIG.totalGarantiN,
        firmeMultiSig: [],
        shreddingLog: null,
      });
    }

    saveStoredGdprRequests([...createdRequests, ...existingGdpr]);
    return createdRequests.length === 1
      ? createdRequests[0]
      : { ...createdRequests[0], requests: createdRequests };
  }
}

export async function fetchGdprErasureRequests(token) {
  try {
    const res = await fetch(`${API_BASE_URL}/gdpr/erasure`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Errore caricamento istanze GDPR.', res.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) throw err;
    return getStoredGdprRequests();
  }
}

export async function rejectGdprErasureRequest(gdprRequestId, motivazione, token) {
  if (!motivazione || motivazione.trim().length < 10) {
    throw new Error(
      'Inserisci una motivazione giuridica dettagliata (es. riferimento Art. 17(3)(b) GDPR).'
    );
  }

  try {
    const res = await fetch(
      `${API_BASE_URL}/gdpr/erasure/${encodeURIComponent(gdprRequestId)}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ motivazione: motivazione.trim() }),
      }
    );
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Errore registrazione rifiuto GDPR.', res.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) throw err;

    const list = getStoredGdprRequests();
    const idx = list.findIndex((g) => g.gdprRequestId === gdprRequestId);
    if (idx === -1) throw new Error('Istanza GDPR non trovata.');

    if (list[idx].stato !== 'PENDING') {
      throw new Error(`L’istanza è già chiusa in stato ${list[idx].stato}.`);
    }

    const updated = {
      ...list[idx],
      stato: 'REJECTED',
      motivazioneRifiuto: motivazione.trim(),
      dataChiusura: new Date().toISOString(),
    };
    const next = [...list];
    next[idx] = updated;
    saveStoredGdprRequests(next);
    return updated;
  }
}

async function executeBurnSbtOnChain(certificateIds, actorLabel) {
  const certIdsBytes32 = certificateIds.map((id) => keccak256(toUtf8Bytes(id)));
  const isPlaceholderContract =
    SBT_CONTRACT_ADDRESS.toLowerCase() === '0x0000000000000000000000000000000000000002';

  if (isMetaMaskAvailable() && !isPlaceholderContract) {
    try {
      const { signer } = await connectMetaMaskWallet({ enforceNetwork: true });
      const contract = new Contract(SBT_CONTRACT_ADDRESS, CERTICHAIN_SBT_RECOVERY_GDPR_ABI, signer);
      const tx = await contract.burnForGDPR(certIdsBytes32);
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        throw new Error('Transazione burnForGDPR fallita on-chain.');
      }
      return receipt.hash;
    } catch (err) {
      throw mapMetaMaskError(err);
    }
  }

  if (isMetaMaskAvailable()) {
    try {
      const { signer, address } = await connectMetaMaskWallet();
      const msg = [
        'CertiChain - Disattivazione Irreversibile Token per Oblio GDPR (UC-06)',
        `Attore Esecutore: ${actorLabel}`,
        `Certificati da bruciare: ${certificateIds.join(', ')}`,
        `Firmatario: ${address}`,
        `Timestamp: ${new Date().toISOString()}`,
      ].join('\n');
      const sig = await signer.signMessage(msg);
      return keccak256(toUtf8Bytes(sig));
    } catch (err) {
      throw mapMetaMaskError(err);
    }
  }

  await new Promise((r) => setTimeout(r, 800));
  return keccak256(toUtf8Bytes(`BURN_${certificateIds.join('_')}_${Date.now()}`));
}

function applyCryptoShreddingLocalState(gdprRequestId, burnTxHash) {
  const list = getStoredGdprRequests();
  const idx = list.findIndex((g) => g.gdprRequestId === gdprRequestId);
  if (idx === -1) throw new Error('Istanza GDPR non trovata.');

  const req = list[idx];
  const idsToDelete = req.certificates.map((c) => c.certificateId);
  const cidsUnpinned = req.certificates.map((c) => c.ipfsCid);

  // Ramo 1: Elimina record e Salt dei certificati
  const allCerts = getStoredCertificates();
  const remainingCerts = allCerts.filter((c) => !idsToDelete.includes(c.certificateId));
  saveStoredCertificates(remainingCerts);

  // Invalida eventuali item di recovery pendenti sui certificati appena bruciati
  const recoveries = getStoredRecoveries();
  let recChanged = false;
  const updatedRecoveries = recoveries.map((rec) => {
    if (rec.codiceFiscale !== req.codiceFiscale || rec.stato === 'COMPLETED') return rec;
    const nextItems = rec.items.map((item) => {
      if (item.statoItem === 'PENDING' && idsToDelete.includes(item.certificateId)) {
        recChanged = true;
        return { ...item, statoItem: 'BURNED_GDPR' };
      }
      return item;
    });
    const allDone = nextItems.every((i) => i.statoItem === 'REISSUED' || i.statoItem === 'BURNED_GDPR');
    return {
      ...rec,
      items: nextItems,
      stato: allDone ? 'COMPLETED' : rec.stato,
      dataCompletamento: allDone ? new Date().toISOString() : rec.dataCompletamento,
    };
  });
  if (recChanged) {
    saveStoredRecoveries(updatedRecoveries);
  }

  const hasOtherActiveTitles = remainingCerts.some(
    (c) => c.codiceFiscale === req.codiceFiscale && c.stato === 'VALID'
  );
  const accountDeleted = req.scopeType === 'ALL_AND_ACCOUNT' || !hasOtherActiveTitles;

  const updatedReq = {
    ...req,
    stato: 'EXECUTED',
    burnTxHash,
    dataChiusura: new Date().toISOString(),
    shreddingLog: {
      postgresRecordsAndSaltsDeleted: idsToDelete,
      postgresAccountDeleted: accountDeleted,
      kmsAesKeysDestroyed: idsToDelete.length,
      ipfsCidsUnpinned: cidsUnpinned,
      executedAt: new Date().toISOString(),
    },
  };

  const next = [...list];
  next[idx] = updatedReq;
  saveStoredGdprRequests(next);
  return updatedReq;
}

export async function reportGdprTxFailure(gdprRequestId, reason, token) {
  try {
    await fetch(
      `${API_BASE_URL}/gdpr/erasure/${encodeURIComponent(gdprRequestId)}/failure`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reason }),
      }
    );
  } catch {
    // Best-effort notification: la pratica resta in stato PENDING
  }
}

export async function approveAndBurnGdprByIssuer(gdprRequestId, certificateIds, token) {
  let burnTxHash;
  try {
    burnTxHash = await executeBurnSbtOnChain(certificateIds, 'Ente Emittente (ISSUER)');
  } catch (err) {
    await reportGdprTxFailure(
      gdprRequestId,
      err?.message || 'Transazione burnForGDPR rifiutata o fallita',
      token
    );
    throw err;
  }

  try {
    const res = await fetch(
      `${API_BASE_URL}/gdpr/erasure/${encodeURIComponent(gdprRequestId)}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ burnTxHash }),
      }
    );
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(
        `${data.message || 'Errore esecuzione Crypto-Shredding.'} (burnTxHash già eseguita: ${burnTxHash})`,
        res.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) throw err;
    return applyCryptoShreddingLocalState(gdprRequestId, burnTxHash);
  }
}

export async function submitGdprMultiSigVote(
  gdprRequestId,
  { walletGarante, firmaEIP712, scadenza },
  token
) {
  try {
    const res = await fetch(
      `${API_BASE_URL}/gdpr/erasure/${encodeURIComponent(gdprRequestId)}/multisig-vote`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ walletGarante, firmaEIP712, scadenza }),
      }
    );
    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Errore voto Multi-Sig GDPR.', res.status);
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) throw err;

    const list = getStoredGdprRequests();
    const idx = list.findIndex((g) => g.gdprRequestId === gdprRequestId);
    if (idx === -1) throw new Error('Istanza GDPR non trovata.');

    const req = list[idx];
    if (req.stato !== 'PENDING') {
      throw new Error(`L’istanza è già chiusa in stato ${req.stato}.`);
    }

    const alreadySigned = req.firmeMultiSig.some(
      (f) => f.walletGarante.toLowerCase() === walletGarante.toLowerCase()
    );
    if (alreadySigned) {
      throw new Error('Hai già firmato questa istanza GDPR Multi-Sig.');
    }

    const nextFirme = [
      ...req.firmeMultiSig,
      { walletGarante, firmaEIP712, timestamp: new Date().toISOString() },
    ];

    const nextList = [...list];
    nextList[idx] = { ...req, firmeMultiSig: nextFirme };
    saveStoredGdprRequests(nextList);

    if (nextFirme.length >= req.sogliaQuorum) {
      const txHash = keccak256(
        toUtf8Bytes(`MULTISIG_BURN_${gdprRequestId}_${Date.now()}`)
      );
      return applyCryptoShreddingLocalState(gdprRequestId, txHash);
    }

    return nextList[idx];
  }
}