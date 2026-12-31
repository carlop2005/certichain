import { Avviso } from './Avviso.jsx';

const TESTI = {
  PREPARA: 'Preparazione in corso: attendi…',
  FIRMA: 'Conferma la transazione in MetaMask.',
  CONFERMA: 'Transazione inviata: attendo la conferma della blockchain…',
  REGISTRA: 'Confermata dalla blockchain: aggiorno l’archivio…',
};

/** Spiega a che punto è un'operazione con più passaggi. */
export function FaseTransazione({ fase, dettaglio }) {
  if (!fase) return null;
  return (
    <Avviso tipo="info">
      <p className="flex items-center gap-2 font-medium">
        <span className="loading loading-spinner loading-xs" aria-hidden="true"></span>
        {TESTI[fase]} {dettaglio}
      </p>
      <p>Non chiudere questa pagina.</p>
    </Avviso>
  );
}
