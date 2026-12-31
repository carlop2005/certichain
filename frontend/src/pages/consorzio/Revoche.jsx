// UC-02: revoca dell'accreditamento di un ateneo.
import { useState } from 'react';
import { Pulsante } from '../../components/Pulsante.jsx';
import { Testata } from '../../components/Testata.jsx';
import { useElenco } from '../../components/useElenco.js';
import { elencaProposte } from '../../services/api.js';
import { ElencoProposte } from './ElencoProposte.jsx';
import { ModaleProponiRevoca } from './ModaleProponiRevoca.jsx';

const ROTTA = '/revocation';
const carica = () => elencaProposte(ROTTA);

export function Revoche() {
  const elenco = useElenco(carica);
  const [aperta, setAperta] = useState(false);
  return (
    <>
      <Testata titolo="Revoche degli atenei" azioni={<Pulsante stile="pericolo" onClick={() => setAperta(true)}>Proponi una revoca</Pulsante>}>
        Togliere a un ateneo la possibilità di emettere certificati. Quelli già emessi restano validi, salvo chiavi rubate.
      </Testata>
      <ElencoProposte rotta={ROTTA} elenco={elenco} vuoto="Nessuna proposta di revoca." />
      {aperta && <ModaleProponiRevoca suProposta={elenco.aggiorna} suChiudi={() => setAperta(false)} />}
    </>
  );
}
