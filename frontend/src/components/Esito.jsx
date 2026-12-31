import { Avviso } from './Avviso.jsx';

/** Messaggi di un'operazione gestita con useAzione. */
export function Esito({ azione }) {
  return (
    <>
      {azione.errore && <Avviso tipo="errore"><p>{azione.errore}</p></Avviso>}
      {azione.successo && <Avviso tipo="successo"><p>{azione.successo}</p></Avviso>}
    </>
  );
}
