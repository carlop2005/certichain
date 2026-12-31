/** Elenco "nome: valore". Le voci con valore null o undefined non si mostrano. */
export function Dati({ voci }) {
  return (
    <dl className="space-y-1.5 rounded-xl bg-base-200/60 p-3.5 text-sm">
      {voci
        .filter(([, valore]) => valore !== null && valore !== undefined)
        .map(([nome, valore]) => (
          <div key={nome} className="flex flex-wrap items-baseline justify-between gap-x-4">
            <dt className="text-base-content/75">{nome}</dt>
            <dd className="min-w-0 text-right font-medium break-words">{valore}</dd>
          </div>
        ))}
    </dl>
  );
}
