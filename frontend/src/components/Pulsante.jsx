const STILI = {
  primario: 'btn-primary',
  scuro: 'bg-linear-to-r from-[#4f46e5] to-[#0e7490] text-white border-none hover:opacity-90',
  metamask: 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-none',
  pericolo: 'bg-red-700 hover:bg-red-600 text-white border-none',
  contorno: 'btn-outline',
  leggero: 'btn-ghost',
};

/** Pulsante che durante l'attesa mostra una rotella e non si può premere due volte. */
export function Pulsante({ stile = 'primario', attesa = false, disabled, className = '', children, type = 'button', ...resto }) {
  return (
    <button type={type} disabled={disabled || attesa} aria-busy={attesa} className={`btn normal-case disabled:opacity-50 ${STILI[stile]} ${className}`} {...resto}>
      {attesa && <span className="loading loading-spinner loading-sm" aria-hidden="true"></span>}
      {children}
    </button>
  );
}
