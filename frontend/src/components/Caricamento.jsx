export function Caricamento({ testo = 'Caricamento…' }) {
  return (
    <p role="status" className="flex items-center justify-center gap-3 py-16 text-base-content/80">
      <span className="loading loading-spinner" aria-hidden="true"></span>
      {testo}
    </p>
  );
}
