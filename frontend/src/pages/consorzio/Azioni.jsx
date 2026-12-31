// Rami di UC-05 e UC-06 in cui il Consorzio agisce al posto di un ateneo revocato (§5.5).
import { Testata } from '../../components/Testata.jsx';
import { useElenco } from '../../components/useElenco.js';
import { elencaProposte } from '../../services/api.js';
import { ElencoProposte } from './ElencoProposte.jsx';

const ROTTA = '/consortium-actions';
const carica = () => elencaProposte(ROTTA);

export function Azioni() {
  const elenco = useElenco(carica);
  return (
    <>
      <Testata titolo="Azioni al posto di atenei revocati">
        Un ateneo revocato non può più aiutare i suoi studenti: se perdono il wallet o chiedono la cancellazione, decide il Consorzio. Le proposte si creano da sole.
      </Testata>
      <ElencoProposte rotta={ROTTA} elenco={elenco} vuoto="Nessuna azione da valutare." />
    </>
  );
}
