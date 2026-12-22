import { Contract, getAddress, keccak256, toUtf8Bytes } from 'ethers';
import {
  PLACEHOLDER_SBT_ADDRESS,
  SBT_CONTRACT_ADDRESS,
  connectMetaMaskWallet,
  createHttpError,
  createReadOnlyProvider,
  isMetaMaskAvailable,
  isNetworkError,
  mapMetaMaskError,
  safeReadJson,
} from './web3Service';
import { getLocalIssuers } from './revocationService';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

const CERTIFICATES_STORAGE_KEY = 'certichain_issued_certificates';
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// ABI allineata alla specifica UML:
// - mintSBT NON salva ipfsCid né dati anagrafici on-chain (UC-03)
// - revoke NON salva la motivazione on-chain (UC-04)
// - getCertificateData e getCertificateOwner supportano letture gasless (UC-07, UC-09, UC-10)
const CERTICHAIN_SBT_ABI = [
  'function mintSBT(address studentWallet, bytes32 certificateId, bytes32 saltedHash, uint256 deadline) external returns (uint256 tokenId)',
  'function revoke(bytes32 certificateId) external',
  'function getCertificateData(bytes32 certificateId) external view returns (bytes32 saltedHash, address issuer, string issuerName, uint8 status, uint256 timestamp, uint256 compromiseDate)',
  'function getCertificateOwner(bytes32 certificateId) external view returns (address)',
  'function ownerOf(uint256 tokenId) external view returns (address)',
  'event CertificateIssued(uint256 indexed tokenId, bytes32 indexed certificateId, address indexed studentWallet, bytes32 saltedHash)',
  'event CertificateRevoked(bytes32 indexed certificateId, address indexed issuer, uint256 timestamp)',
];

function isPlaceholderSbtContract() {
  return SBT_CONTRACT_ADDRESS.toLowerCase() === PLACEHOLDER_SBT_ADDRESS.toLowerCase();
}

const MOCK_REGISTERED_STUDENTS = [
  {
    codiceFiscale: 'RSSMRA99A01A662W',
    nome: 'Mario',
    cognome: 'Rossi',
    walletAddress: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    attivo: true,
  },
  {
    codiceFiscale: 'BNCGPP00B15A662K',
    nome: 'Giuseppe',
    cognome: 'Bianchi',
    walletAddress: '0x8626f6940E2eb28930eFb4CeF49B2d1F2C9C1199',
    attivo: true,
  },
  {
    codiceFiscale: 'VRDLCA98C45F205X',
    nome: 'Lucia',
    cognome: 'Verdi',
    walletAddress: '0xdD2FD4581271e230360230F9337D5c0430Bf44C0',
    attivo: false,
  },
];

const INITIAL_ISSUED_CERTIFICATES = [
  {
    certificateId: 'CERT-2026-8841',
    titolo: 'Laurea Magistrale in Ingegneria Informatica',
    tipoTitolo: 'Laurea Magistrale',
    voto: '110/110 e Lode',
    dataConseguimento: '2026-10-22',
    studenteNome: 'Mario Rossi',
    codiceFiscale: 'RSSMRA99A01A662W',
    studentWallet: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    issuerName: 'Politecnico di Bari',
    issuerWallet: '0x9A2f8E41c09B34D2187aE65c12B890F34d1141B8',
    salt: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    saltedHash: '0x8f9c2b4a71e03d91c5f8a2b10e4491d0c3b8a1726e5f4d3c2b1a098765433e41',
    ipfsCid: 'QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco',
    txHash: '0x4a7d1ed414474e4033ac29ccb8653d9b1b4290123456789abcdef0123456789a',
    stato: 'VALID',
    dataEmissione: '2026-10-23T09:15:00.000Z',
    motivoRevoca: null,
    dettaglioMotivazione: null,
    dataRevoca: null,
    revocationTxHash: null,
  },
  {
    certificateId: 'CERT-2026-9104',
    titolo: 'Laurea Triennale in Ingegneria Informatica',
    tipoTitolo: 'Laurea Triennale',
    voto: '108/110',
    dataConseguimento: '2026-07-18',
    studenteNome: 'Giuseppe Bianchi',
    codiceFiscale: 'BNCGPP00B15A662K',
    studentWallet: '0x8626f6940E2eb28930eFb4CeF49B2d1F2C9C1199',
    issuerName: 'Politecnico di Bari',
    issuerWallet: '0x9A2f8E41c09B34D2187aE65c12B890F34d1141B8',
    salt: '9f8e7d6c5b4a39281726354453627180',
    saltedHash: '0x3d7e1a9044b28f1c9a02e76d53c1b894f021a6d8e3c7b5a1904827163549bc12',
    ipfsCid: 'QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
    txHash: '0x9b1c4e820f3a6d51c7e29a84b0156f3d8e2c4a917b6d5e3f2a1c0b9d8e7f6a54',
    stato: 'VALID',
    dataEmissione: '2026-07-19T11:40:00.000Z',
    motivoRevoca: null,
    dettaglioMotivazione: null,
    dataRevoca: null,
    revocationTxHash: null,
  },
];

export function getStoredCertificates() {
  try {
    const raw = localStorage.getItem(CERTICHAIN_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(CERTICHAIN_STORAGE_KEY, JSON.stringify(INITIAL_ISSUED_CERTIFICATES));
      return INITIAL_ISSUED_CERTIFICATES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_ISSUED_CERTIFICATES;
  } catch {
    return INITIAL_ISSUED_CERTIFICATES;
  }
}

export function saveStoredCertificates(list) {
  localStorage.setItem(CERTICHAIN_STORAGE_KEY, JSON.stringify(list));
}

function generateMockCidV0() {
  const bytes = new Uint8Array(44);
  window.crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += BASE58_ALPHABET[bytes[i] % BASE58_ALPHABET.length];
  }
  return `Qm${suffix}`;
}

function generateUniqueCertificateId(existingList) {
  const year = new Date().getFullYear();
  const used = new Set(existingList.map((c) => c.certificateId));
  let candidate;
  do {
    candidate = `CERT-${year}-${Math.floor(1000 + Math.random() * 9000)}`;
  } while (used.has(candidate));
  return candidate;
}

export async function computeFileSha256(file) {
  if (!window.crypto?.subtle) {
    throw new Error('Web Crypto API non disponibile: usa HTTPS o localhost.');
  }
  const buffer = await file.arrayBuffer();
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
  const hashBytes = Array.from(new Uint8Array(hashBuffer));
  return '0x' + hashBytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Calcola SHA-256(PDF bytes + Salt UTF-8 bytes) lato client (UC-03 / UC-09)
export async function computeSaltedPdfHash(file, salt) {
  if (!window.crypto?.subtle) {
    throw new Error('Web Crypto API non disponibile: usa HTTPS o localhost.');
  }
  const cleanSalt = String(salt || '').trim();
  if (!cleanSalt) {
    throw new Error('Salt mancante: impossibile calcolare l’impronta offuscata Salted SHA-256.');
  }
  const fileBuffer = await file.arrayBuffer();
  const saltEncoded = new TextEncoder().encode(cleanSalt);
  const combined = new Uint8Array(fileBuffer.byteLength + saltEncoded.byteLength);
  combined.set(new Uint8Array(fileBuffer), 0);
  combined.set(saltEncoded, fileBuffer.byteLength);

  const saltedDigest = await window.crypto.subtle.digest('SHA-256', combined);
  return (
    '0x' +
    Array.from(new Uint8Array(saltedDigest), (b) => b.toString(16).padStart(2, '0')).join('')
  );
}

// Tenta di estrarre localmente certificateId e salt dai metadati/URL QR incorporati nel PDF (UC-09).
// Se non presenti in chiaro nel flusso PDF (es. QR rasterizzato), restituisce { found: false }
// attivando il fallback di inserimento manuale previsto dalla specifica.
export async function extractQrPayloadFromPdfBytes(file) {
  try {
    const buffer = await file.arrayBuffer();
    const text = new TextDecoder('latin1').decode(buffer);

    const urlMatch = text.match(/\/verifica\?[^\s)"'<>\\]+/i);
    if (urlMatch) {
      const qs = urlMatch[0].split('?')[1] || '';
      const params = new URLSearchParams(qs.replace(/&amp;/g, '&'));
      const certId = params.get('id') || params.get('certificateId') || '';
      const salt = params.get('salt') || '';
      if (certId) {
        return { found: true, certificateId: certId.trim(), salt: salt.trim() };
      }
    }

    const idMatch = text.match(/CERT-\d{4}-[A-Za-z0-9-]+/);
    const saltMatch = text.match(/(?:salt|certichain_salt)["'=:\s]+([a-fA-F0-9]{16,128})/i);
    if (idMatch && saltMatch) {
      return { found: true, certificateId: idMatch[0], salt: saltMatch[1] };
    }

    return { found: false, certificateId: idMatch ? idMatch[0] : '', salt: '' };
  } catch {
    return { found: false, certificateId: '', salt: '' };
  }
}

export async function fetchIssuerCertificates(token) {
  try {
    const response = await fetch(`${API_BASE_URL}/certificates/issued`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || 'Errore caricamento certificati emessi.',
        response.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }
    return getStoredCertificates();
  }
}

export async function lookupStudentByFiscalCode(codiceFiscale, token) {
  const normalizedCf = codiceFiscale.trim().toUpperCase();
  const cfRegex = /^[A-Z]{6}[0-9]{2}[A-Z][0-9]{2}[A-Z][0-9]{3}[A-Z]$/;

  if (!cfRegex.test(normalizedCf)) {
    throw new Error('Formato Codice Fiscale non valido (attesi 16 caratteri alfanumerici).');
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/students?cf=${encodeURIComponent(normalizedCf)}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }
    );

    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || 'Studente non censito nella piattaforma CertiChain.',
        response.status
      );
    }

    if (!data.attivo || !data.walletAddress) {
      throw createHttpError('Account studente non attivo o privo di wallet associato.', 409);
    }

    return {
      ...data,
      walletAddress: getAddress(data.walletAddress),
    };
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const found = MOCK_REGISTERED_STUDENTS.find((s) => s.codiceFiscale === normalizedCf);
    if (!found) {
      throw createHttpError(
        `Nessun Titolare registrato con Codice Fiscale ${normalizedCf}. Lo studente deve prima completare UC-11.`,
        404
      );
    }
    if (!found.attivo) {
      throw createHttpError(
        `L’account di ${found.nome} ${found.cognome} (${normalizedCf}) risulta disattivato: impossibile emettere SBT.`,
        409
      );
    }

    return {
      ...found,
      walletAddress: getAddress(found.walletAddress),
    };
  }
}

export async function prepareCertificateOffChain(
  {
    titolo,
    tipoTitolo,
    voto,
    dataConseguimento,
    codiceFiscale,
    studentWallet,
    studenteNome,
    issuerName = 'Politecnico di Bari',
    issuerWallet = null,
    previousCertificateId = null,
    pdfFile,
    rawPdfSha256,
  },
  token
) {
  const checksummedStudentWallet = getAddress(studentWallet);
  const checksummedIssuerWallet = issuerWallet ? getAddress(issuerWallet) : null;
  const cleanPrevId = previousCertificateId ? String(previousCertificateId).trim() : null;

  const formData = new FormData();
  formData.append('pdf', pdfFile);
  formData.append('titolo', titolo.trim());
  formData.append('tipoTitolo', tipoTitolo);
  if (voto) formData.append('voto', voto.trim());
  formData.append('dataConseguimento', dataConseguimento);
  formData.append('codiceFiscale', codiceFiscale.trim().toUpperCase());
  formData.append('studentWallet', checksummedStudentWallet);
  formData.append('rawPdfSha256', rawPdfSha256);
  if (cleanPrevId) formData.append('previousCertificateId', cleanPrevId);

  try {
    const response = await fetch(`${API_BASE_URL}/certificates/prepare`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });

    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || `Errore preparazione off-chain (${response.status}).`,
        response.status
      );
    }

    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const saltBytes = new Uint8Array(16);
    window.crypto.getRandomValues(saltBytes);
    const saltHex = Array.from(saltBytes, (b) => b.toString(16).padStart(2, '0')).join('');

    const saltedHash = await computeSaltedPdfHash(pdfFile, saltHex);

    const certificateId = generateUniqueCertificateId(getStoredCertificates());
    const ipfsCid = generateMockCidV0();
    const deadline = Math.floor(Date.now() / 1000) + 15 * 60;

    return {
      certificateId,
      salt: saltHex,
      saltedHash,
      rawPdfSha256,
      ipfsCid,
      studentWallet: checksummedStudentWallet,
      studenteNome,
      codiceFiscale: codiceFiscale.trim().toUpperCase(),
      issuerName,
      issuerWallet: checksummedIssuerWallet,
      previousCertificateId: cleanPrevId,
      titolo: titolo.trim(),
      tipoTitolo,
      voto: voto ? voto.trim() : null,
      dataConseguimento,
      deadline,
      stato: 'PENDING_TX',
    };
  }
}

export async function notifyMintTxSubmitted(certificateId, txHash, token) {
  if (!certificateId || !txHash) return { ok: false };
  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(certificateId)}/tx`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ txHash }),
      }
    );
    return { ok: response.ok };
  } catch {
    return { ok: false };
  }
}

export async function mintCertificateSBTOnChain(preparedData, { onTxSubmitted } = {}) {
  const certIdBytes32 = keccak256(toUtf8Bytes(preparedData.certificateId));
  const studentAddress = getAddress(preparedData.studentWallet);

  if (isMetaMaskAvailable() && !isPlaceholderSbtContract()) {
    let txHash = null;
    try {
      const { signer } = await connectMetaMaskWallet({ enforceNetwork: true });
      const contract = new Contract(SBT_CONTRACT_ADDRESS, CERTICHAIN_SBT_ABI, signer);

      // Solo metadati essenziali on-chain: nessun CID IPFS né dato anagrafico (UC-03)
      const tx = await contract.mintSBT(
        studentAddress,
        certIdBytes32,
        preparedData.saltedHash,
        preparedData.deadline
      );

      txHash = tx.hash;
      // Notifica immediata al Backend appena la tx viene inviata, PRIMA della conferma in blocco
      await onTxSubmitted?.(tx.hash);

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        const failedErr = new Error('La transazione mintSBT è fallita o è stata annullata on-chain.');
        failedErr.txHash = txHash;
        failedErr.txBroadcasted = true;
        throw failedErr;
      }
      return { txHash: receipt.hash, blockNumber: receipt.blockNumber };
    } catch (err) {
      const mapped = mapMetaMaskError(err);
      if (txHash) {
        mapped.txHash = txHash;
        mapped.txBroadcasted = true;
      }
      throw mapped;
    }
  }

  if (isMetaMaskAvailable()) {
    try {
      const { signer, address } = await connectMetaMaskWallet({ enforceNetwork: true });
      const previewTxMessage = [
        'CertiChain - Autorizzazione Emissione SBT On-Chain (UC-03)',
        `Certificato ID: ${preparedData.certificateId}`,
        `Destinatario (Titolare): ${studentAddress}`,
        `Salted Hash: ${preparedData.saltedHash}`,
        `Deadline: ${new Date(preparedData.deadline * 1000).toISOString()}`,
        `Emittente: ${address}`,
      ].join('\n');

      const sig = await signer.signMessage(previewTxMessage);
      const mockHash = keccak256(toUtf8Bytes(sig));
      await onTxSubmitted?.(mockHash);
      return {
        txHash: mockHash,
        blockNumber: Math.floor(7200000 + Math.random() * 50000),
      };
    } catch (err) {
      throw mapMetaMaskError(err);
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 900));
  const mockHash = keccak256(toUtf8Bytes(`${preparedData.certificateId}_${Date.now()}`));
  await onTxSubmitted?.(mockHash);
  return {
    txHash: mockHash,
    blockNumber: 7210450,
  };
}

export async function confirmCertificateMinting(preparedData, txHash, token) {
  if (!txHash) {
    throw new Error('Hash della transazione mancante: impossibile confermare il certificato.');
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(preparedData.certificateId)}/confirm`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ txHash }),
      }
    );

    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || 'Errore durante la conferma finale del certificato.',
        response.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const finalizedRecord = {
      ...preparedData,
      txHash,
      stato: 'VALID',
      dataEmissione: new Date().toISOString(),
      motivoRevoca: null,
      dettaglioMotivazione: null,
      dataRevoca: null,
      revocationTxHash: null,
    };

    const current = getStoredCertificates().filter(
      (c) => c.certificateId !== preparedData.certificateId
    );
    saveStoredCertificates([finalizedRecord, ...current]);
    return finalizedRecord;
  }
}

export async function rollbackPreparedCertificate(certificateId, reason, token) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(certificateId)}/rollback`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reason }),
      }
    );
    if (!response.ok) {
      const data = await safeReadJson(response);
      return { ok: false, error: data.message || `Rollback HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message };
  }
}

// UC-04 Passo 1: Crea pratica preliminare PENDING_REVOCATION + audit log sul Backend prima di MetaMask
export async function initiateCertificateRevocation(
  certificateId,
  { motivoRevoca, dettaglioMotivazione },
  token
) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(certificateId)}/revoke/init`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          motivoRevoca,
          dettaglioMotivazione: dettaglioMotivazione.trim(),
        }),
      }
    );
    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || `Operazione di revoca non autorizzata (${response.status}).`,
        response.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const current = getStoredCertificates();
    const target = current.find((c) => c.certificateId === certificateId);
    if (!target) {
      throw createHttpError('Certificato non trovato nel registro dell’ente emittente.', 404);
    }
    if (target.stato === 'REVOKED') {
      throw createHttpError(`Il certificato ${certificateId} risulta già revocato.`, 409);
    }

    return {
      certificateId,
      praticaId: `PREV-${Date.now().toString().slice(-6)}`,
      stato: 'PENDING_REVOCATION',
    };
  }
}

export async function notifyRevokeTxSubmitted(certificateId, txHash, token) {
  if (!certificateId || !txHash) return { ok: false };
  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(certificateId)}/revoke/tx`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ txHash }),
      }
    );
    return { ok: response.ok };
  } catch {
    return { ok: false };
  }
}

export async function cancelCertificateRevocation(certificateId, reason, token) {
  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(certificateId)}/revoke/cancel`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reason }),
      }
    );
    if (!response.ok) {
      const data = await safeReadJson(response);
      return { ok: false, error: data.message || `Annullamento revoca HTTP ${response.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message };
  }
}

export async function revokeCertificateOnChain(
  { certificateId, motivoRevoca, dettaglioMotivazione },
  { onTxSubmitted } = {}
) {
  const certIdBytes32 = keccak256(toUtf8Bytes(certificateId));

  if (isMetaMaskAvailable() && !isPlaceholderSbtContract()) {
    let txHash = null;
    try {
      const { signer } = await connectMetaMaskWallet({ enforceNetwork: true });
      const contract = new Contract(SBT_CONTRACT_ADDRESS, CERTICHAIN_SBT_ABI, signer);

      // Specifica UC-04: lo Smart Contract riceve solo certificateId (motivazione off-chain su DB)
      const tx = await contract.revoke(certIdBytes32);
      txHash = tx.hash;
      await onTxSubmitted?.(tx.hash);

      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) {
        const failedErr = new Error('La transazione revoke() è fallita o è stata annullata on-chain.');
        failedErr.txHash = txHash;
        failedErr.txBroadcasted = true;
        throw failedErr;
      }
      return { revocationTxHash: receipt.hash, blockNumber: receipt.blockNumber };
    } catch (err) {
      const mapped = mapMetaMaskError(err);
      if (txHash) {
        mapped.txHash = txHash;
        mapped.txBroadcasted = true;
      }
      throw mapped;
    }
  }

  if (isMetaMaskAvailable()) {
    try {
      const { signer, address } = await connectMetaMaskWallet({ enforceNetwork: true });
      const previewRevokeMessage = [
        'CertiChain - Revoca Irreversibile Certificato On-Chain (UC-04)',
        `Certificato ID: ${certificateId}`,
        `Certificato Hash (bytes32): ${certIdBytes32}`,
        `Causale Revoca (off-chain): ${motivoRevoca}`,
        `Riferimento Istruttorio: ${dettaglioMotivazione.trim()}`,
        `Emittente Firmatario: ${address}`,
        `Timestamp: ${new Date().toISOString()}`,
      ].join('\n');

      const sig = await signer.signMessage(previewRevokeMessage);
      const mockHash = keccak256(toUtf8Bytes(sig));
      await onTxSubmitted?.(mockHash);
      return {
        revocationTxHash: mockHash,
        blockNumber: Math.floor(7260000 + Math.random() * 50000),
      };
    } catch (err) {
      throw mapMetaMaskError(err);
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 900));
  const mockHash = keccak256(toUtf8Bytes(`REVOKE_${certificateId}_${Date.now()}`));
  await onTxSubmitted?.(mockHash);
  return {
    revocationTxHash: mockHash,
    blockNumber: 7265120,
  };
}

export async function confirmCertificateRevocation(
  certificateId,
  { revocationTxHash, motivoRevoca, dettaglioMotivazione },
  token
) {
  if (!revocationTxHash) {
    throw new Error('Hash della transazione di revoca mancante.');
  }

  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(certificateId)}/revoke`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          txHash: revocationTxHash,
          motivoRevoca,
          dettaglioMotivazione: dettaglioMotivazione.trim(),
        }),
      }
    );

    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || `Errore conferma revoca (${response.status}).`,
        response.status
      );
    }
    return data;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    const current = getStoredCertificates();
    const index = current.findIndex((c) => c.certificateId === certificateId);
    if (index === -1) {
      throw createHttpError('Certificato non trovato nel registro dell’ente emittente.', 404);
    }

    const target = current[index];
    if (target.stato === 'REVOKED') {
      throw createHttpError(`Il certificato ${certificateId} risulta già revocato.`, 409);
    }

    const revokedRecord = {
      ...target,
      stato: 'REVOKED',
      motivoRevoca,
      dettaglioMotivazione: dettaglioMotivazione.trim(),
      dataRevoca: new Date().toISOString(),
      revocationTxHash,
    };

    const updatedList = [...current];
    updatedList[index] = revokedRecord;
    saveStoredCertificates(updatedList);
    return revokedRecord;
  }
}

/* ========================================================================== */
/* UC-09 / UC-10: LETTURE READ-ONLY GASLESS SULLO SMART CONTRACT              */
/* ========================================================================== */

function normalizeOnChainStatus(rawStatus) {
  if (typeof rawStatus === 'string') return rawStatus.toUpperCase();
  const n = Number(rawStatus);
  if (n === 1) return 'VALID';
  if (n === 2) return 'REVOKED';
  if (n === 3) return 'BURNED_GDPR';
  return 'UNKNOWN';
}

export async function verifyCertificateOnChain(certificateId) {
  const cleanId = String(certificateId || '').trim();
  if (!cleanId) {
    throw new Error('Inserisci un ID certificato valido.');
  }

  const provider = createReadOnlyProvider();
  if (provider && !isPlaceholderSbtContract()) {
    try {
      const certIdBytes32 = keccak256(toUtf8Bytes(cleanId));
      const contract = new Contract(SBT_CONTRACT_ADDRESS, CERTICHAIN_SBT_ABI, provider);
      const data = await contract.getCertificateData(certIdBytes32);
      const [saltedHash, issuerAddress, issuerName, statusRaw, timestampRaw, compromiseRaw] = data;

      const ZERO_HASH = '0x' + '0'.repeat(64);
      if (!saltedHash || saltedHash === ZERO_HASH) {
        return { found: false, source: 'ON_CHAIN' };
      }

      const timestamp = Number(timestampRaw) * 1000;
      const compromiseMs = Number(compromiseRaw) > 0 ? Number(compromiseRaw) * 1000 : null;
      const isIssuerCompromised = Boolean(compromiseMs && timestamp > compromiseMs);

      return {
        found: true,
        source: 'ON_CHAIN',
        certificateId: cleanId,
        saltedHash,
        issuerAddress,
        issuerName: issuerName || 'Ente Emittente Certificato',
        stato: normalizeOnChainStatus(statusRaw),
        timestamp,
        compromiseDate: compromiseMs ? new Date(compromiseMs).toISOString() : null,
        isIssuerCompromised,
      };
    } catch {
      return { found: false, source: 'ON_CHAIN' };
    }
  }

  // Fallback locale solo per test/dev senza Smart Contract deployato.
  // Non restituisce dati anagrafici (studenteNome / codiceFiscale) in rispetto della specifica UC-09.
  const certs = getStoredCertificates();
  const issuers = getLocalIssuers();
  const found = certs.find(
    (c) =>
      c.certificateId?.toLowerCase() === cleanId.toLowerCase() ||
      c.saltedHash?.toLowerCase() === cleanId.toLowerCase()
  );

  if (!found) {
    return { found: false, source: 'LOCAL_MOCK' };
  }

  const matchedIssuer = issuers.find(
    (i) =>
      (found.issuerWallet &&
        i.walletAteneo?.toLowerCase() === found.issuerWallet.toLowerCase()) ||
      i.denominazioneUfficiale?.toLowerCase() === (found.issuerName || '').toLowerCase()
  );

  const issuedMs = new Date(found.dataEmissione).getTime();
  const compromiseMs =
    matchedIssuer?.stato === 'REVOKED' &&
    matchedIssuer?.causaRevoca === 'COMPROMISSIONE_CHIAVI' &&
    matchedIssuer?.dataCompromissione
      ? new Date(matchedIssuer.dataCompromissione).getTime()
      : null;

  return {
    found: true,
    source: 'LOCAL_MOCK',
    certificateId: found.certificateId,
    saltedHash: found.saltedHash,
    rawPdfSha256: found.rawPdfSha256 || null,
    issuerAddress: found.issuerWallet || matchedIssuer?.walletAteneo || null,
    issuerName: found.issuerName || matchedIssuer?.denominazioneUfficiale || 'Ente Emittente',
    issuerStatus: matchedIssuer?.stato || 'ACTIVE',
    stato: found.stato,
    timestamp: issuedMs,
    compromiseDate: compromiseMs ? new Date(compromiseMs).toISOString() : null,
    isIssuerCompromised: Boolean(compromiseMs && issuedMs > compromiseMs),
  };
}

export async function getCertificateOwnerOnChain(certificateId) {
  const cleanId = String(certificateId || '').trim();
  if (!cleanId) {
    throw new Error('ID certificato mancante.');
  }

  const provider = createReadOnlyProvider();
  if (provider && !isPlaceholderSbtContract()) {
    const certIdBytes32 = keccak256(toUtf8Bytes(cleanId));
    const contract = new Contract(SBT_CONTRACT_ADDRESS, CERTICHAIN_SBT_ABI, provider);
    const owner = await contract.getCertificateOwner(certIdBytes32);
    return getAddress(owner);
  }

  const found = getStoredCertificates().find(
    (c) => c.certificateId?.toLowerCase() === cleanId.toLowerCase()
  );
  if (!found || !found.studentWallet) {
    throw new Error('Titolare SBT non trovato per il certificato richiesto.');
  }
  return getAddress(found.studentWallet);
}

/* ========================================================================== */
/* UC-07: VERIFICA TITOLARITÀ ON-CHAIN, DOWNLOAD CIFRATO E DECIFRATURA AES    */
/* ========================================================================== */

function base64ToUint8Array(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hexOrBase64ToBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  const str = String(input || '').trim();
  if (/^(0x)?[0-9a-fA-F]{32,}$/.test(str) && str.length % 2 === 0) {
    const clean = str.startsWith('0x') ? str.slice(2) : str;
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  return base64ToUint8Array(str);
}

export async function decryptPdfAes256({
  encryptedPdf,
  aesKey,
  iv,
  algorithm = 'AES-GCM',
}) {
  if (!window.crypto?.subtle) {
    throw new Error('Web Crypto API non disponibile: impossibile decifrare localmente il PDF.');
  }
  const keyBytes = hexOrBase64ToBytes(aesKey);
  if (keyBytes.byteLength !== 32) {
    throw new Error('Chiave AES-256 non valida (attesi 32 byte).');
  }
  const ivBytes = hexOrBase64ToBytes(iv);
  const cipherBytes = hexOrBase64ToBytes(encryptedPdf);

  const cryptoKey = await window.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: algorithm },
    false,
    ['decrypt']
  );

  const plainBuffer = await window.crypto.subtle.decrypt(
    { name: algorithm, iv: ivBytes },
    cryptoKey,
    cipherBytes
  );
  return new Blob([plainBuffer], { type: 'application/pdf' });
}

function buildMinimalDemoPdfBytes(cert) {
  const safeTitle = String(cert.titolo || 'Certificato Accademico').replace(/[()\\]/g, ' ');
  const safeId = String(cert.certificateId || '').replace(/[()\\]/g, ' ');
  const safeIssuer = String(cert.issuerName || 'Ateneo').replace(/[()\\]/g, ' ');
  const pdfText = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length 220 >> stream`,
    'BT /F1 18 Tf 50 720 Td (CertiChain - Certificato Accademico) Tj',
    `0 -30 Td /F1 13 Tf (${safeTitle}) Tj`,
    `0 -22 Td /F1 11 Tf (ID: ${safeId}) Tj`,
    `0 -18 Td /F1 11 Tf (Ente Emittente: ${safeIssuer}) Tj`,
    `0 -18 Td /F1 10 Tf (Verifica: /verifica?id=${safeId}${cert.salt ? `&salt=${cert.salt}` : ''}) Tj`,
    'ET',
    'endstream endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    'xref',
    '0 6',
    '0000000000 65535 f ',
    'trailer << /Size 6 /Root 1 0 R >>',
    'startxref',
    '0',
    '%%EOF',
  ].join('\n');
  return new TextEncoder().encode(pdfText);
}

export async function downloadStudentCertificate(cert, connectedWallet, token) {
  if (!cert?.certificateId) {
    throw new Error('Certificato non valido.');
  }
  if (!connectedWallet) {
    throw new Error('Wallet non collegato: impossibile verificare la titolarità SBT.');
  }

  // Passo 1: Verifica read-only della titolarità SBT e dello stato on-chain
  const [onChainData, onChainOwner] = await Promise.all([
    verifyCertificateOnChain(cert.certificateId),
    getCertificateOwnerOnChain(cert.certificateId),
  ]);

  if (!onChainData.found) {
    throw createHttpError('Certificato inesistente o rimosso tramite Crypto-Shredding.', 404);
  }
  if (onChainOwner.toLowerCase() !== connectedWallet.toLowerCase()) {
    throw createHttpError(
      'Accesso negato: il wallet collegato non corrisponde al titolare on-chain dell’SBT.',
      403
    );
  }
  if (onChainData.stato === 'REVOKED') {
    throw createHttpError(
      'Certificato in stato REVOKED: visualizzazione in chiaro e download disabilitati.',
      403
    );
  }

  // Passo 2: Recupero PDF cifrato da IPFS e chiave AES-256 dal Backend (canale TLS)
  try {
    const response = await fetch(
      `${API_BASE_URL}/certificates/${encodeURIComponent(cert.certificateId)}/download`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }
    );
    const data = await safeReadJson(response);
    if (!response.ok) {
      throw createHttpError(
        data.message || `Download non autorizzato (${response.status}).`,
        response.status
      );
    }

    if (!data.encryptedPdf || !data.aesKey || !data.iv) {
      throw createHttpError('Risposta download incompleta (PDF cifrato o chiave mancanti).', 502);
    }

    // Passo 3: Decifratura locale AES-256 nel browser dello studente
    const blob = await decryptPdfAes256({
      encryptedPdf: data.encryptedPdf,
      aesKey: data.aesKey,
      iv: data.iv,
      algorithm: data.algorithm || 'AES-GCM',
    });

    return {
      blob,
      filename: data.filename || `${cert.certificateId}.pdf`,
    };
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }

    // Fallback locale dev: cifra e decifra realmente con Web Crypto AES-256-GCM nel browser
    const keyBytes = new Uint8Array(32);
    const ivBytes = new Uint8Array(12);
    window.crypto.getRandomValues(keyBytes);
    window.crypto.getRandomValues(ivBytes);

    const cryptoKey = await window.crypto.subtle.importKey(
      'raw',
      keyBytes,
      { name: 'AES-GCM' },
      false,
      ['encrypt']
    );
    const plainDemo = buildMinimalDemoPdfBytes(cert);
    const encryptedBuffer = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivBytes },
      cryptoKey,
      plainDemo
    );

    const blob = await decryptPdfAes256({
      encryptedPdf: new Uint8Array(encryptedBuffer),
      aesKey: keyBytes,
      iv: ivBytes,
      algorithm: 'AES-GCM',
    });

    return {
      blob,
      filename: `${cert.certificateId}.pdf`,
      simulated: true,
    };
  }
}