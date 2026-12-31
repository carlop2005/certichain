import { useEffect, useId, useRef } from 'react';

/** Finestra in primo piano. Usa <dialog>: il browser gestisce da solo tasto Esc e navigazione da tastiera. */
export function Modale({ titolo, suChiudi, bloccata = false, children }) {
  const finestra = useRef(null);
  const id = useId();

  useEffect(() => {
    const elemento = finestra.current;
    elemento.showModal();
    return () => elemento.close();
  }, []);

  return (
    <dialog
      ref={finestra}
      aria-labelledby={id}
      className="modal"
      onCancel={(evento) => {
        evento.preventDefault();
        if (!bloccata) suChiudi();
      }}
    >
      <div className="modal-box max-w-xl space-y-4">
        <div className="flex items-start justify-between gap-4">
          <h2 id={id} className="text-lg font-bold">{titolo}</h2>
          <button type="button" onClick={suChiudi} disabled={bloccata} aria-label="Chiudi" className="btn btn-sm btn-circle btn-ghost">✕</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
