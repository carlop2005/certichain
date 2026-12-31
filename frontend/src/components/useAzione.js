import { useCallback, useState } from 'react';
import { testoErrore } from '../services/errori.js';

/**
 * Esegue un'operazione mostrando attesa, esito o errore.
 * @returns {{ inCorso: boolean, errore: string, successo: string, esegui: (azione: () => Promise<string | void>) => Promise<boolean> }}
 *   il testo restituito dall'azione diventa il messaggio di successo; "esegui" restituisce true se è riuscita
 */
export function useAzione() {
  const [stato, setStato] = useState({ inCorso: false, errore: '', successo: '' });
  const esegui = useCallback(async (azione) => {
    setStato({ inCorso: true, errore: '', successo: '' });
    try {
      const successo = (await azione()) ?? '';
      setStato({ inCorso: false, errore: '', successo });
      return true;
    } catch (errore) {
      setStato({ inCorso: false, errore: testoErrore(errore), successo: '' });
      return false;
    }
  }, []);
  return { ...stato, esegui };
}
