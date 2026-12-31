import { useId } from 'react';

/**
 * Campo di un modulo con etichetta sempre visibile.
 * "come" sceglie l'elemento: input, textarea o select. "scuro" serve nelle pagine pubbliche.
 */
export function Campo({ etichetta, aiuto, come: Elemento = 'input', scuro = false, className = '', ...resto }) {
  const id = useId();
  const base = { input: 'input', textarea: 'textarea', select: 'select' }[Elemento];
  const tipo = resto.type === 'file' ? 'file-input' : base;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={`block text-sm font-medium ${scuro ? 'text-slate-200' : ''}`}>
        {etichetta}
        {!resto.required && <span className={`font-normal ${scuro ? 'text-slate-400' : 'text-base-content/70'}`}> (facoltativo)</span>}
      </label>
      <Elemento
        id={id}
        aria-describedby={aiuto ? `${id}-aiuto` : undefined}
        className={`${tipo} w-full ${scuro ? 'bg-slate-950 border-slate-600 text-slate-100' : ''} ${className}`}
        {...resto}
      />
      {aiuto && <p id={`${id}-aiuto`} className={`text-xs ${scuro ? 'text-slate-400' : 'text-base-content/70'}`}>{aiuto}</p>}
    </div>
  );
}
