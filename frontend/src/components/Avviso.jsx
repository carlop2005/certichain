const STILI = {
  successo: { classe: 'bg-emerald-50 border-emerald-600 text-emerald-950', segno: '✓' },
  errore: { classe: 'bg-red-50 border-red-600 text-red-950', segno: '✕' },
  attenzione: { classe: 'bg-amber-50 border-amber-500 text-amber-950', segno: '!' },
  info: { classe: 'bg-sky-50 border-sky-600 text-sky-950', segno: 'i' },
};

/** Riquadro di messaggio. Gli screen reader lo leggono appena compare (aria-live); oltre al colore c'è sempre un segno. */
export function Avviso({ tipo = 'info', children, className = '' }) {
  const { classe, segno } = STILI[tipo];
  return (
    <div role={tipo === 'errore' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-lg border-l-4 p-4 text-sm ${classe} ${className}`}>
      <span aria-hidden="true" className="font-bold">{segno}</span>
      <div className="min-w-0 flex-1 space-y-2">{children}</div>
    </div>
  );
}
