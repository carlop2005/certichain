// Elenco delle proposte da votare: uguale per accreditamenti, revoche e azioni del Consorzio (§5.4, §5.5).
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Caricamento } from '../../components/Caricamento.jsx';
import { Filtri } from '../../components/Filtri.jsx';
import { Vuoto } from '../../components/Vuoto.jsx';
import { ModaleVoto } from './ModaleVoto.jsx';
import { SchedaProposta } from './SchedaProposta.jsx';

const FILTRI = [['TUTTE', 'Tutte'], ['PENDING', 'Da votare'], ['APPROVED', 'In esecuzione'], ['EXECUTED', 'Eseguite'], ['REJECTED', 'Respinte']];

/** "elenco" è il risultato di useElenco; "rotta" il percorso delle API. */
export function ElencoProposte({ rotta, elenco: { elementi, errore, aggiorna }, vuoto }) {
  const [filtro, setFiltro] = useState('TUTTE');
  const [scelta, setScelta] = useState(null); // { proposta, voto }
  const visibili = elementi?.filter((p) => filtro === 'TUTTE' || p.stato === filtro);

  return (
    <>
      <Filtri etichetta="Filtra per stato" opzioni={FILTRI} scelto={filtro} suScelta={setFiltro} />
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      {!elementi && !errore && <Caricamento />}
      {visibili?.length === 0 && <Vuoto>{vuoto}</Vuoto>}
      <div className="grid gap-6 md:grid-cols-2">
        {visibili?.map((proposta) => (
          <SchedaProposta key={proposta.propostaId} rotta={rotta} proposta={proposta} suVoto={(voto) => setScelta({ proposta, voto })} suCambio={aggiorna} />
        ))}
      </div>
      {scelta && <ModaleVoto rotta={rotta} {...scelta} suVotato={aggiorna} suChiudi={() => setScelta(null)} />}
    </>
  );
}
