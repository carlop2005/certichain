import { useState } from 'react';
import { breve } from '../services/formati.js';

/** Codice lungo (id, indirizzo, hash) abbreviato, con pulsante per copiarlo intero. */
export function Codice({ valore, nome = 'codice', intero = false }) {
  const [copiato, setCopiato] = useState(false);
  if (!valore) return '—';

  const copia = async () => {
    await navigator.clipboard.writeText(valore);
    setCopiato(true);
    setTimeout(() => setCopiato(false), 2000);
  };
  return (
    <span className="inline-flex max-w-full items-center gap-1 font-mono text-xs">
      <span title={valore} className="break-all">{intero ? valore : breve(valore)}</span>
      <button type="button" onClick={copia} aria-label={`Copia ${nome}`} className="btn btn-ghost btn-xs font-sans text-inherit underline hover:text-slate-900">
        {copiato ? 'Copiato' : 'Copia'}
      </button>
    </span>
  );
}
