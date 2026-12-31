/** Pulsanti per filtrare un elenco. "opzioni": [[valore, testo], …] */
export function Filtri({ etichetta, opzioni, scelto, suScelta }) {
  return (
    <div role="group" aria-label={etichetta} className="join flex-wrap">
      {opzioni.map(([valore, testo]) => (
        <button
          key={valore}
          type="button"
          aria-pressed={scelto === valore}
          onClick={() => suScelta(valore)}
          className={`btn btn-sm join-item normal-case ${scelto === valore ? 'btn-primary' : 'btn-outline'}`}
        >
          {testo}
        </button>
      ))}
    </div>
  );
}
