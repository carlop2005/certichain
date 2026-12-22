import { BrowserProvider, JsonRpcProvider, getAddress, verifyTypedData } from 'ethers';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
export const EXPECTED_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 11155111); // Sepolia default
export const RPC_URL = import.meta.env.VITE_RPC_URL || '';
export const SBT_CONTRACT_ADDRESS =
  import.meta.env.VITE_SBT_CONTRACT_ADDRESS || '0x0000000000000000000000000000000000000002';
export const MULTISIG_CONTRACT_ADDRESS =
  import.meta.env.VITE_MULTISIG_ADDRESS || '0x0000000000000000000000000000000000000001';

export const PLACEHOLDER_SBT_ADDRESS = '0x0000000000000000000000000000000000000002';

// Dominio e tipi EIP-712 condivisi tra UC-08 (firma Studente) e UC-10 (verifica Verificatore)
export const OWNERSHIP_PROOF_DOMAIN_NAME = 'CertiChainOwnershipProof';
export const OWNERSHIP_PROOF_TTL_SECONDS = 5 * 60;
export const OWNERSHIP_PROOF_TYPES = {
  OwnershipProof: [
    { name: 'certificateId', type: 'string' },
    { name: 'nonce', type: 'string' },
    { name: 'expiration', type: 'uint256' },
  ],
};

export class HttpError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.isHttpError = true;
  }
}

export function createHttpError(message, status = 500) {
  return new HttpError(message, status);
}

export function isNetworkError(err) {
  return !err?.isHttpError && err instanceof TypeError;
}

export async function safeReadJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

export function isMetaMaskAvailable() {
  return typeof window !== 'undefined' && typeof window.ethereum !== 'undefined';
}

export function mapMetaMaskError(err) {
  if (err?.code === 4001 || err?.code === 'ACTION_REJECTED') {
    return new Error('Operazione annullata dall’utente su MetaMask.');
  }
  if (err?.code === -32002) {
    return new Error('Richiesta già aperta su MetaMask: controlla l’estensione del browser.');
  }
  if (err?.code === 4902) {
    return new Error('Rete blockchain non configurata su MetaMask. Aggiungila e riprova.');
  }
  if (err?.code === 'INSUFFICIENT_FUNDS') {
    return new Error('Fondi insufficienti nel wallet per pagare le gas fee della transazione.');
  }
  return err instanceof Error ? err : new Error('Errore imprevisto durante l’interazione con MetaMask.');
}

export async function connectMetaMaskWallet({ enforceNetwork = false } = {}) {
  if (!isMetaMaskAvailable()) {
    throw new Error('MetaMask non rilevato. Installa l’estensione per proseguire.');
  }

  try {
    const provider = new BrowserProvider(window.ethereum);
    const accounts = await provider.send('eth_requestAccounts', []);

    if (!accounts || accounts.length === 0) {
      throw new Error('Nessun account selezionato su MetaMask.');
    }

    const address = getAddress(accounts[0]);
    let network = await provider.getNetwork();
    let chainId = Number(network.chainId);

    if (enforceNetwork && chainId !== EXPECTED_CHAIN_ID) {
      const hexChainId = '0x' + EXPECTED_CHAIN_ID.toString(16);
      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: hexChainId }],
      });
      const updatedProvider = new BrowserProvider(window.ethereum);
      network = await updatedProvider.getNetwork();
      chainId = Number(network.chainId);
      const signer = await updatedProvider.getSigner();
      return { provider: updatedProvider, signer, address, chainId };
    }

    const signer = await provider.getSigner();
    return { provider, signer, address, chainId };
  } catch (err) {
    throw mapMetaMaskError(err);
  }
}

export async function authenticateWithSiwe({ expectedRole }) {
  const { signer, address, chainId } = await connectMetaMaskWallet();

  let nonce = null;
  let serverMessage = null;
  let backendReachable = true;

  try {
    const nonceRes = await fetch(
      `${API_BASE_URL}/auth/nonce?walletAddress=${encodeURIComponent(address)}`
    );
    const data = await safeReadJson(nonceRes);

    if (!nonceRes.ok) {
      throw createHttpError(
        data.message || 'Wallet non censito o non autorizzato.',
        nonceRes.status
      );
    }

    if (!data.nonce) {
      throw createHttpError('Risposta nonce non valida dal server.', nonceRes.status);
    }

    nonce = data.nonce;
    if (typeof data.message === 'string' && data.message.trim()) {
      serverMessage = data.message;
    }
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }
    backendReachable = false;
  }

  if (!backendReachable && !import.meta.env.DEV) {
    throw createHttpError('Impossibile contattare il server di autenticazione.', 503);
  }

  if (!nonce) {
    nonce = crypto.randomUUID().replace(/-/g, '');
  }

  const issuedAt = new Date().toISOString();
  const expirationTime = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  const siweMessage =
    serverMessage ||
    [
      `${window.location.host} wants you to sign in with your Ethereum account:`,
      address,
      '',
      `Accesso al Portale Accademico CertiChain (Profilo: ${expectedRole})`,
      '',
      `URI: ${window.location.origin}`,
      'Version: 1',
      `Chain ID: ${chainId}`,
      `Nonce: ${nonce}`,
      `Issued At: ${issuedAt}`,
      `Expiration Time: ${expirationTime}`,
    ].join('\n');

  let signature;
  try {
    signature = await signer.signMessage(siweMessage);
  } catch (err) {
    throw mapMetaMaskError(err);
  }

  if (backendReachable) {
    try {
      const verifyRes = await fetch(`${API_BASE_URL}/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress: address,
          message: siweMessage,
          signature,
          expectedRole,
        }),
      });

      const verifyData = await safeReadJson(verifyRes);
      if (!verifyRes.ok) {
        throw createHttpError(
          verifyData.message || 'Verifica firma SIWE fallita sul server.',
          verifyRes.status
        );
      }

      if (!verifyData.token) {
        throw createHttpError('Token di sessione mancante nella risposta del server.', verifyRes.status);
      }

      return {
        token: verifyData.token,
        walletAddress: getAddress(verifyData.walletAddress || address),
        role: verifyData.role || expectedRole,
        chainId,
      };
    } catch (err) {
      if (!isNetworkError(err)) {
        throw err;
      }
    }
  }

  if (!import.meta.env.DEV) {
    throw createHttpError('Impossibile verificare la firma SIWE sul server.', 503);
  }

  return {
    token: `dev_siwe_${signature.slice(2, 26)}`,
    walletAddress: address,
    role: expectedRole,
    chainId,
  };
}

export async function signOwnershipProof(buildMessageFn) {
  const { signer, address, chainId } = await connectMetaMaskWallet();
  const message = buildMessageFn({ address, chainId });

  try {
    const signature = await signer.signMessage(message);
    return { address, chainId, message, signature };
  } catch (err) {
    throw mapMetaMaskError(err);
  }
}

export async function signEIP712Payload({
  domainName = 'CertiChain',
  verifyingContract,
  types,
  value,
  enforceNetwork = true,
}) {
  const { signer, address, chainId } = await connectMetaMaskWallet({ enforceNetwork });

  const domain = {
    name: domainName,
    version: '1',
    chainId,
    ...(verifyingContract ? { verifyingContract } : {}),
  };

  try {
    const signature = await signer.signTypedData(domain, types, value);
    return { address, chainId, domain, signature };
  } catch (err) {
    throw mapMetaMaskError(err);
  }
}

export function createReadOnlyProvider() {
  if (RPC_URL) {
    return new JsonRpcProvider(RPC_URL);
  }
  if (isMetaMaskAvailable()) {
    return new BrowserProvider(window.ethereum);
  }
  return null;
}

export function generateRandomNonce() {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isValidNonce(nonce) {
  if (typeof nonce !== 'string') return false;
  const trimmed = nonce.trim();
  return /^[a-zA-Z0-9_-]{6,128}$/.test(trimmed);
}

// UC-08: Genera prova di possesso wallet off-chain EIP-712 (Challenge-Response)
export async function generateOwnershipProofChallenge({ certificateId, nonce }) {
  const cleanCertId = String(certificateId || '').trim();
  if (!cleanCertId) {
    throw new Error('ID certificato mancante per la generazione della prova di possesso.');
  }

  let effectiveNonce = String(nonce || '').trim();
  if (effectiveNonce) {
    if (!isValidNonce(effectiveNonce)) {
      throw new Error(
        'Formato nonce non valido: usa solo caratteri alfanumerici, "_" o "-" (6-128 caratteri).'
      );
    }
  } else {
    effectiveNonce = generateRandomNonce();
  }

  const expiration = Math.floor(Date.now() / 1000) + OWNERSHIP_PROOF_TTL_SECONDS;
  const payload = {
    certificateId: cleanCertId,
    nonce: effectiveNonce,
    expiration,
  };

  const { address, chainId, domain, signature } = await signEIP712Payload({
    domainName: OWNERSHIP_PROOF_DOMAIN_NAME,
    verifyingContract: SBT_CONTRACT_ADDRESS,
    types: OWNERSHIP_PROOF_TYPES,
    value: payload,
    enforceNetwork: true,
  });

  return {
    domain,
    payload,
    signature,
    signerAddress: address,
    chainId,
    expiresAtIso: new Date(expiration * 1000).toISOString(),
  };
}

// UC-10: Verifica crittografica locale EIP-712 (verifyTypedData) della prova consegnata dal candidato
export function verifyOwnershipProofLocally({
  domain,
  payload,
  signature,
  expectedCertificateId,
  expectedNonce = '',
}) {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Payload della challenge mancante o non valido.' };
  }
  if (!signature || typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature.trim())) {
    return { valid: false, error: 'Firma EIP-712 malformata o non valida (attesi 65 byte in hex).' };
  }

  const certId = String(payload.certificateId || '').trim();
  const nonce = String(payload.nonce || '').trim();
  const expiration = Number(payload.expiration);

  if (!certId || !nonce || !Number.isFinite(expiration)) {
    return {
      valid: false,
      error: 'Campi obbligatori mancanti nel payload (certificateId, nonce, expiration).',
    };
  }

  if (expectedCertificateId && certId.toLowerCase() !== expectedCertificateId.trim().toLowerCase()) {
    return {
      valid: false,
      error: `Il certificateId nel payload (${certId}) non corrisponde al certificato verificato (${expectedCertificateId}).`,
    };
  }

  const cleanExpectedNonce = String(expectedNonce || '').trim();
  if (cleanExpectedNonce && nonce !== cleanExpectedNonce) {
    return {
      valid: false,
      error: 'Il codice sfida (nonce) contenuto nella prova non coincide con quello concordato.',
    };
  }

  const nowUnix = Math.floor(Date.now() / 1000);
  if (expiration <= nowUnix) {
    return {
      valid: false,
      error: 'Prova crittografica scaduta: richiedi al candidato una nuova firma temporanea (UC-08).',
    };
  }

  const resolvedDomain =
    domain && typeof domain === 'object'
      ? {
          name: domain.name || OWNERSHIP_PROOF_DOMAIN_NAME,
          version: domain.version || '1',
          chainId: Number(domain.chainId || EXPECTED_CHAIN_ID),
          ...(domain.verifyingContract ? { verifyingContract: domain.verifyingContract } : {}),
        }
      : {
          name: OWNERSHIP_PROOF_DOMAIN_NAME,
          version: '1',
          chainId: EXPECTED_CHAIN_ID,
          verifyingContract: SBT_CONTRACT_ADDRESS,
        };

  try {
    const recovered = verifyTypedData(
      resolvedDomain,
      OWNERSHIP_PROOF_TYPES,
      { certificateId: certId, nonce, expiration },
      signature.trim()
    );
    return {
      valid: true,
      signerAddress: getAddress(recovered),
      payload: { certificateId: certId, nonce, expiration },
      domain: resolvedDomain,
    };
  } catch {
    return {
      valid: false,
      error: 'Firma digitale non decodificabile o non corrispondente al payload fornito.',
    };
  }
}

export function subscribeMetaMaskEvents({ onAccountsChanged, onChainChanged }) {
  if (!isMetaMaskAvailable() || typeof window.ethereum.on !== 'function') {
    return () => {};
  }

  const handleAccounts = (accounts) => {
    let normalized = null;
    if (accounts?.[0]) {
      try {
        normalized = getAddress(accounts[0]);
      } catch {
        normalized = null;
      }
    }
    onAccountsChanged?.(normalized);
  };

  const handleChain = (hexChainId) => {
    const parsed = parseInt(hexChainId, 16);
    if (!Number.isNaN(parsed)) {
      onChainChanged?.(parsed);
    }
  };

  window.ethereum.on('accountsChanged', handleAccounts);
  window.ethereum.on('chainChanged', handleChain);

  return () => {
    window.ethereum.removeListener?.('accountsChanged', handleAccounts);
    window.ethereum.removeListener?.('chainChanged', handleChain);
  };
}