// Sessione JWT e ruolo dell'utente (§6.6). Non chiama il Backend: lo fanno le pagine.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { osservaAccount } from '../services/metamask.js';
import { EVENTO_SCADUTA, cancellaSessione, leggiSessione, salvaSessione } from '../services/sessione.js';

const AuthContext = createContext(null);

/** Pagina iniziale di ogni ruolo. */
export const AREA = { GARANTE: '/consorzio', ISSUER: '/universita', TITOLARE: '/studente' };

export function AuthProvider({ children }) {
  const [sessione, setSessione] = useState(leggiSessione);
  const [avviso, setAvviso] = useState('');

  const accedi = useCallback((nuova) => {
    salvaSessione(nuova);
    setAvviso('');
    setSessione(nuova);
  }, []);

  const esci = useCallback((messaggio = '') => {
    cancellaSessione();
    setAvviso(messaggio);
    setSessione(null);
  }, []);

  useEffect(() => {
    const scaduta = (evento) => esci(evento.detail);
    window.addEventListener(EVENTO_SCADUTA, scaduta);
    return () => window.removeEventListener(EVENTO_SCADUTA, scaduta);
  }, [esci]);

  const wallet = sessione?.utente.walletAddress;
  useEffect(() => {
    if (!wallet) return undefined;
    // "null" significa solo che MetaMask è bloccato: la sessione resta valida.
    return osservaAccount((account) => {
      if (account && account !== wallet) esci('Hai cambiato account in MetaMask: accedi di nuovo.');
    });
  }, [wallet, esci]);

  const valore = useMemo(() => ({ utente: sessione?.utente ?? null, avviso, accedi, esci }), [sessione, avviso, accedi, esci]);
  return <AuthContext.Provider value={valore}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
