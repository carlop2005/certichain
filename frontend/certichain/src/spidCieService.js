import { createHttpError, isNetworkError, safeReadJson } from './web3Service';

export { submitStudentWalletRecovery } from './recoveryGdprService';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
const OIDC_SESSION_KEY = 'certichain_oidc_tx';
const OIDC_TX_TTL_MS = 10 * 60 * 1000;

// Evita fallimenti su doppio mount di React StrictMode per lo stesso code+state
const callbackPromiseCache = new Map();

export const SPID_IDENTITY_PROVIDERS = [
  { id: 'posteid', name: 'PosteID (Poste Italiane)' },
  { id: 'arubaid', name: 'Aruba ID' },
  { id: 'infocertid', name: 'InfoCert ID' },
  { id: 'intesaid', name: 'Intesa ID' },
  { id: 'lepidaid', name: 'LepidaID' },
  { id: 'namirialid', name: 'Namirial ID' },
  { id: 'sielteid', name: 'Sielte ID' },
  { id: 'spiditalia', name: 'SPIDItalia (Register.it)' },
  { id: 'timid', name: 'TIM ID' },
];

function base64UrlEncode(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generatePkcePair() {
  if (!window.crypto?.subtle || !window.crypto?.getRandomValues) {
    throw new Error('Web Crypto API non disponibile: usa HTTPS o localhost.');
  }

  const randomBytes = new Uint8Array(32);
  window.crypto.getRandomValues(randomBytes);
  const codeVerifier = base64UrlEncode(randomBytes);

  const encoder = new TextEncoder();
  const digest = await window.crypto.subtle.digest('SHA-256', encoder.encode(codeVerifier));
  const codeChallenge = base64UrlEncode(digest);

  return { codeVerifier, codeChallenge };
}

function isSafeHttpUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function initiateSpidCieLogin({ providerType, idpId = 'cie_3.0', flow }) {
  const state = crypto.randomUUID();
  const { codeVerifier, codeChallenge } = await generatePkcePair();
  const redirectUri = `${window.location.origin}/auth/callback`;

  const txContext = {
    state,
    codeVerifier,
    providerType,
    idpId,
    flow,
    createdAt: Date.now(),
  };
  sessionStorage.setItem(OIDC_SESSION_KEY, JSON.stringify(txContext));

  try {
    const res = await fetch(`${API_BASE_URL}/auth/oidc/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerType,
        idpId,
        flow,
        state,
        codeChallenge,
        codeChallengeMethod: 'S256',
        redirectUri,
      }),
    });

    const data = await safeReadJson(res);
    if (!res.ok) {
      sessionStorage.removeItem(OIDC_SESSION_KEY);
      throw createHttpError(
        data.message || `Errore avvio autenticazione ${providerType} (${res.status}).`,
        res.status
      );
    }

    if (!data.authorizationUrl || !isSafeHttpUrl(data.authorizationUrl)) {
      sessionStorage.removeItem(OIDC_SESSION_KEY);
      throw createHttpError('URL di autorizzazione IdP non valido.', res.status);
    }

    window.location.assign(data.authorizationUrl);
    return;
  } catch (err) {
    if (!isNetworkError(err)) {
      throw err;
    }
    if (!import.meta.env.DEV) {
      sessionStorage.removeItem(OIDC_SESSION_KEY);
      throw createHttpError('Impossibile contattare il servizio di autenticazione SPID/CIE.', 503);
    }
  }

  const mockCode = `oidc_mock_${providerType.toLowerCase()}_${crypto.randomUUID().slice(0, 8)}`;
  const callbackUrl = `${redirectUri}?code=${encodeURIComponent(mockCode)}&state=${encodeURIComponent(state)}&simulated=1`;
  window.location.assign(callbackUrl);
}

export async function handleSpidCieCallback(searchParams) {
  const error = searchParams.get('error');
  if (error) {
    sessionStorage.removeItem(OIDC_SESSION_KEY);
    throw new Error(
      searchParams.get('error_description') || 'Autenticazione SPID/CIE annullata o negata dal provider.'
    );
  }

  const code = searchParams.get('code');
  const returnedState = searchParams.get('state');
  const isSimulated = searchParams.get('simulated') === '1';

  if (!code || !returnedState) {
    return null;
  }

  const cacheKey = `${code}:${returnedState}`;
  if (callbackPromiseCache.has(cacheKey)) {
    return callbackPromiseCache.get(cacheKey);
  }

  const promise = (async () => {
    const rawTx = sessionStorage.getItem(OIDC_SESSION_KEY);
    sessionStorage.removeItem(OIDC_SESSION_KEY);

    if (!rawTx) {
      throw new Error('Sessione SPID/CIE scaduta o non valida. Ripeti l’autenticazione.');
    }

    let txContext;
    try {
      txContext = JSON.parse(rawTx);
    } catch {
      throw new Error('Contesto sessione SPID/CIE corrotto. Ripeti l’autenticazione.');
    }

    if (!txContext || txContext.state !== returnedState) {
      throw new Error('Errore di sicurezza OIDC: parametro state non corrispondente.');
    }

    if (!txContext.createdAt || Date.now() - txContext.createdAt > OIDC_TX_TTL_MS) {
      throw new Error('Sessione SPID/CIE scaduta (timeout 10 minuti). Ripeti l’autenticazione.');
    }

    if (!isSimulated || !import.meta.env.DEV) {
      const res = await fetch(`${API_BASE_URL}/auth/oidc/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          codeVerifier: txContext.codeVerifier,
          providerType: txContext.providerType,
          idpId: txContext.idpId,
          redirectUri: `${window.location.origin}/auth/callback`,
        }),
      });

      const data = await safeReadJson(res);
      if (!res.ok) {
        throw createHttpError(
          data.message || 'Errore durante la verifica dell’asserzione SPID/CIE.',
          res.status
        );
      }

      return {
        spidAssertion: data.spidAssertion,
        codiceFiscale: data.codiceFiscale,
        nome: data.nome,
        cognome: data.cognome,
        providerType: txContext.providerType,
        idpId: txContext.idpId,
        flow: txContext.flow,
      };
    }

    return {
      spidAssertion: `eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.mock_${txContext.providerType}_${Date.now()}`,
      codiceFiscale: 'RSSMRA99A01A662W',
      nome: 'Mario',
      cognome: 'Rossi',
      providerType: txContext.providerType,
      idpId: txContext.idpId,
      flow: txContext.flow,
    };
  })();

  callbackPromiseCache.set(cacheKey, promise);
  promise
    .then(() => {
      setTimeout(() => callbackPromiseCache.delete(cacheKey), 30000);
    })
    .catch(() => {
      callbackPromiseCache.delete(cacheKey);
    });

  return promise;
}

export async function registerStudentAccount({
  spidAssertion,
  codiceFiscale,
  nome,
  cognome,
  walletAddress,
  signature,
}) {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spidAssertion,
        codiceFiscale,
        nome,
        cognome,
        walletAddress,
        signature,
      }),
    });

    const data = await safeReadJson(res);
    if (!res.ok) {
      throw createHttpError(data.message || 'Registrazione rifiutata dal server.', res.status);
    }

    return {
      token: data.token,
      walletAddress: data.walletAddress || walletAddress,
      role: 'TITOLARE',
    };
  } catch (err) {
    if (!isNetworkError(err) || !import.meta.env.DEV) {
      throw err;
    }

    const tokenSuffix = typeof signature === 'string' && signature.length >= 26
      ? signature.slice(2, 26)
      : crypto.randomUUID().replace(/-/g, '').slice(0, 24);

    return {
      token: `dev_register_${tokenSuffix}`,
      walletAddress,
      role: 'TITOLARE',
    };
  }
}