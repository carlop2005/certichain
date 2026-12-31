import { useEffect, useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { Esito } from '../../components/Esito.jsx';
import { Modale } from '../../components/Modale.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { elencaEnti, proponiRevoca } from '../../services/api.js';
import { idCasuale } from '../../services/cripto.js';
import { testoErrore } from '../../services/errori.js';
import { firmaVoto } from '../../services/governance.js';

const GIORNI_FIRMA_S = 45 * 24 * 60 * 60;

/** Adesso, nel formato di <input type="datetime-local"> e nell'ora del computer. */
function adessoLocale() {
  const adesso = new Date();
  return new Date(adesso - adesso.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ModaleProponiRevoca({ suProposta, suChiudi }) {
  const { utente } = useAuth();
  const [enti, setEnti] = useState(null);
  const [erroreEnti, setErroreEnti] = useState('');
  const [enteId, setEnteId] = useState('');
  const [causa, setCausa] = useState('PERDITA_REQUISITI');
  const [quando, setQuando] = useState('');
  const [motivazione, setMotivazione] = useState('');
  const azione = useAzione();
  const compromessa = causa === 'COMPROMISSIONE_CHIAVI';

  useEffect(() => {
    let attivo = true;
    elencaEnti('ISSUER').then(
      (elementi) => attivo && setEnti(elementi),
      (problema) => attivo && setErroreEnti(testoErrore(problema))
    );
    return () => {
      attivo = false;
    };
  }, []);

  const proponi = async (evento) => {
    evento.preventDefault();
    const riuscita = await azione.esegui(async () => {
      // In UC-02 id e scadenza li crea il browser, perché si firma PRIMA di inviare (D-13).
      const propostaId = idCasuale();
      const scadenzaFirma = Math.floor(Date.now() / 1000) + GIORNI_FIRMA_S;
      const dataCompromissione = compromessa ? new Date(quando).toISOString() : null;
      const ente = enti.find((e) => e.id === enteId);
      const firmaEIP712 = await firmaVoto({ propostaId, tipoAzione: 'REVOCA_ENTE', ente, dataCompromissione, scadenzaFirma }, true, utente.walletAddress);
      await proponiRevoca({ propostaId, enteId, motivazione: motivazione.trim(), causa, dataCompromissione, scadenzaFirma, firmaEIP712 });
      await suProposta();
    });
    if (riuscita) suChiudi();
  };

  return (
    <Modale titolo="Proponi la revoca di un ateneo" suChiudi={suChiudi} bloccata={azione.inCorso}>
      <form onSubmit={proponi} className="space-y-4">
        {erroreEnti && <Avviso tipo="errore"><p>{erroreEnti}</p></Avviso>}
        {enti?.length === 0 && <Avviso tipo="info"><p>Non ci sono atenei accreditati.</p></Avviso>}
        <Campo come="select" required etichetta="Ateneo" value={enteId} onChange={(e) => setEnteId(e.target.value)}>
          <option value="">Scegli…</option>
          {enti?.map((e) => <option key={e.id} value={e.id}>{e.denominazioneUfficiale} ({e.codiceAteneo})</option>)}
        </Campo>
        <Campo come="select" required etichetta="Causa" value={causa} onChange={(e) => setCausa(e.target.value)}>
          <option value="PERDITA_REQUISITI">Perdita dei requisiti</option>
          <option value="COMPROMISSIONE_CHIAVI">Chiavi rubate o compromesse</option>
        </Campo>
        {compromessa && (
          <Campo required etichetta="Da quando le chiavi sono compromesse" type="datetime-local" value={quando} max={adessoLocale()} onChange={(e) => setQuando(e.target.value)}
            aiuto="I certificati emessi dopo questo momento risulteranno non attendibili." />
        )}
        <Campo come="textarea" required rows={3} etichetta="Motivazione" value={motivazione} onChange={(e) => setMotivazione(e.target.value)} maxLength={2000} />
        <Avviso tipo="attenzione"><p>La tua firma vale già come primo voto favorevole. Un ateneo revocato non può tornare con lo stesso wallet.</p></Avviso>
        <Esito azione={azione} />
        <Pulsante type="submit" stile="pericolo" className="w-full" attesa={azione.inCorso}>Firma e proponi</Pulsante>
      </form>
    </Modale>
  );
}
