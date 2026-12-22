import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { EXPECTED_CHAIN_ID, isMetaMaskAvailable, subscribeMetaMaskEvents } from './web3Service';

const AuthContext = createContext(null);
const SESSION_KEY = 'certichain_session';

export const ROLE_HOME = {
  TITOLARE: '/studente',
  ISSUER: '/universita',
  GARANTE: '/garante',
};

const EMPTY_SESSION = {
  token: null,
  walletAddress: null,
  role: null,
  chainId: null,
};

function normalizeSession(raw) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    typeof raw.token !== 'string' ||
    !raw.token.trim() ||
    typeof raw.role !== 'string' ||
    !ROLE_HOME[raw.role]
  ) {
    return EMPTY_SESSION;
  }

  return {
    token: raw.token,
    walletAddress: typeof raw.walletAddress === 'string' ? raw.walletAddress : null,
    role: raw.role,
    chainId: typeof raw.chainId === 'number' && !Number.isNaN(raw.chainId) ? raw.chainId : null,
  };
}

function readStoredSession() {
  try {
    const saved = localStorage.getItem(SESSION_KEY);
    if (!saved) return EMPTY_SESSION;
    const normalized = normalizeSession(JSON.parse(saved));
    if (!normalized.token) {
      localStorage.removeItem(SESSION_KEY);
    }
    return normalized;
  } catch {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // Storage non disponibile
    }
    return EMPTY_SESSION;
  }
}

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(readStoredSession);
  const [activeChainId, setActiveChainId] = useState(auth.chainId);

  const login = useCallback(({ token, walletAddress, role, chainId = null }) => {
    const session = normalizeSession({ token, walletAddress, role, chainId });
    if (!session.token) {
      throw new Error('Dati di sessione non validi o ruolo non riconosciuto.');
    }
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // Prosegue con sessione in memoria
    }
    setAuth(session);
    setActiveChainId(session.chainId);
  }, []);

  const logout = useCallback(() => {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // Storage non disponibile
    }
    setAuth(EMPTY_SESSION);
    setActiveChainId(null);
  }, []);

  useEffect(() => {
    return subscribeMetaMaskEvents({
      onAccountsChanged: (newAccount) => {
        if (!auth.token) return;
        if (
          !newAccount ||
          (auth.walletAddress && newAccount.toLowerCase() !== auth.walletAddress.toLowerCase())
        ) {
          logout();
        }
      },
      onChainChanged: (newChainId) => {
        setActiveChainId(newChainId);
      },
    });
  }, [auth.token, auth.walletAddress, logout]);

  useEffect(() => {
    const handleStorage = (e) => {
      if (e.key === SESSION_KEY) {
        const next = readStoredSession();
        setAuth(next);
        setActiveChainId(next.chainId);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ...auth,
        activeChainId,
        expectedChainId: EXPECTED_CHAIN_ID,
        isWrongNetwork: Boolean(activeChainId && activeChainId !== EXPECTED_CHAIN_ID),
        metamaskAvailable: isMetaMaskAvailable(),
        isAuthenticated: Boolean(auth.token && auth.role && ROLE_HOME[auth.role]),
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve essere utilizzato all’interno di AuthProvider.');
  }
  return ctx;
}