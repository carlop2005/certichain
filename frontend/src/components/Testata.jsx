/** Titolo di una pagina delle aree riservate, con testo di spiegazione ed eventuali pulsanti. */
export function Testata({ titolo, children, azioni }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-base-300 pb-4">
      <div className="max-w-3xl">
        <h1 className="text-2xl font-bold">{titolo}</h1>
        <p className="mt-1 text-sm text-base-content/75">{children}</p>
      </div>
      {azioni}
    </div>
  );
}
