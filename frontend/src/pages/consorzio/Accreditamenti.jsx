// UC-01, lato Garanti.
import { Testata } from '../../components/Testata.jsx';
import { useElenco } from '../../components/useElenco.js';
import { elencaProposte } from '../../services/api.js';
import { ElencoProposte } from './ElencoProposte.jsx';

const ROTTA = '/accreditation';
const carica = () => elencaProposte(ROTTA);

export function Accreditamenti() {
  const elenco = useElenco(carica);
  return (
    <>
      <Testata titolo="Richieste di accreditamento">Atenei che chiedono di poter emettere certificati. Controlla che il wallet sia davvero dell’ateneo prima di approvare.</Testata>
      <ElencoProposte rotta={ROTTA} elenco={elenco} vuoto="Nessuna richiesta di accreditamento." />
    </>
  );
}
