import { Link } from 'react-router-dom';
import { PaginaScura, Riquadro } from '../components/PaginaScura.jsx';

export function NonTrovata() {
  return (
    <PaginaScura titolo="Pagina non trovata" sottotitolo="L’indirizzo non corrisponde a nessuna pagina di CertiChain.">
      <Riquadro><Link to="/" className="btn btn-primary w-full">Torna alla pagina iniziale</Link></Riquadro>
    </PaginaScura>
  );
}

/** Si vede solo se una pagina ha un errore imprevisto o non si riesce a scaricarla. */
export function ErrorePagina() {
  return (
    <PaginaScura titolo="Qualcosa è andato storto" sottotitolo="La pagina non si è caricata. Controlla la connessione e riprova.">
      <Riquadro><button type="button" onClick={() => window.location.reload()} className="btn btn-primary w-full">Ricarica la pagina</button></Riquadro>
    </PaginaScura>
  );
}
