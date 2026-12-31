import { useCallback, useEffect, useRef, useState } from 'react';
import { testoErrore } from '../services/errori.js';

const INTERVALLO_MS = 10_000;

/**
 * Carica un elenco dal Backend e lo tiene aggiornato, così si vedono da soli i cambi confermati dalla blockchain.
 * @param {() => Promise<object[]>} carica funzione di api.js: deve essere sempre la stessa (definita fuori dal componente)
 * @returns {{ elementi: object[] | null, errore: string, aggiorna: () => Promise<void> }} elementi è null finché carica
 */
export function useElenco(carica) {
  const [elementi, setElementi] = useState(null);
  const [errore, setErrore] = useState('');
  const giro = useRef(0);

  const aggiorna = useCallback(async () => {
    giro.current += 1;
    const mio = giro.current;
    try {
      const nuovi = await carica();
      if (mio !== giro.current) return; // nel frattempo è partita una richiesta più recente
      setElementi(nuovi);
      setErrore('');
    } catch (problema) {
      if (mio === giro.current) setErrore(testoErrore(problema));
    }
  }, [carica]);

  useEffect(() => {
    const seVisibile = () => document.visibilityState === 'visible' && aggiorna();
    const primo = setTimeout(aggiorna);
    const timer = setInterval(seVisibile, INTERVALLO_MS);
    return () => {
      clearTimeout(primo);
      clearInterval(timer);
      giro.current += 1; // la pagina è chiusa: le risposte in arrivo si ignorano
    };
  }, [aggiorna]);

  return { elementi, errore, aggiorna };
}
