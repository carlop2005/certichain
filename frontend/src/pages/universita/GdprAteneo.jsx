// UC-06, lato ateneo: approva (con cancellazione on-chain) oppure rifiuta motivando.
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { BadgeStato } from '../../components/BadgeStato.jsx';
import { Campo } from '../../components/Campo.jsx';
import { CampoOperatore } from '../../components/CampoOperatore.jsx';
import { Caricamento } from '../../components/Caricamento.jsx';
import { Dati } from '../../components/Dati.jsx';
import { Esito } from '../../components/Esito.jsx';
import { FaseTransazione } from '../../components/FaseTransazione.jsx';
import { Modale } from '../../components/Modale.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { Testata } from '../../components/Testata.jsx';
import { Vuoto } from '../../components/Vuoto.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useElenco } from '../../components/useElenco.js';
import { useOperatore } from '../../components/useOperatore.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { annullaTxGdpr, approvaGdpr, elencaGdpr, registraTxGdpr, rifiutaGdpr } from '../../services/api.js';
import { attendiFinche } from '../../services/attese.js';
import { eseguiTransazione } from '../../services/contratto.js';
import { dataOra } from '../../services/formati.js';

const MAX_PER_TRANSAZIONE = 50; // limite del contratto (§4.2)

export function GdprAteneo() {
  const { elementi, errore, aggiorna } = useElenco(elencaGdpr);
  const [scelta, setScelta] = useState(null); // { richiesta, tipo: 'APPROVA' | 'RIFIUTA' }
  const Finestra = scelta?.tipo === 'APPROVA' ? ModaleApprova : ModaleRifiuta;

  return (
    <>
      <Testata titolo="Cancellazioni GDPR">Studenti che chiedono di cancellare i propri certificati. Bisogna rispondere entro 72 ore.</Testata>
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      {!elementi && !errore && <Caricamento />}
      {elementi?.length === 0 && <Vuoto>Nessuna richiesta di cancellazione.</Vuoto>}
      {elementi?.map((r) => (
        <article key={r.richiestaId} data-richiesta={r.richiestaId} className="card border border-base-300 bg-base-100 shadow-sm">
          <div className="card-body gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="card-title text-lg">{r.titolare ? `${r.titolare.nome} ${r.titolare.cognome}` : 'Studente cancellato'}</h2>
              <BadgeStato stato={r.stato} />
            </div>
            <Dati
              voci={[
                ['Richiesta del', dataOra(r.dataRichiesta)],
                ['Rispondere entro', r.stato === 'PENDING' ? dataOra(r.dataLimite) : null],
                ['Chiusa il', r.dataEvasione && dataOra(r.dataEvasione)],
                ['Certificati', r.certificati.map((c) => c.titoloStudio ?? 'cancellato').join(', ')],
                ['Motivo del rifiuto', r.motivazioneRifiuto],
              ]}
            />
            {r.stato === 'PENDING' && (
              <div className="flex flex-wrap gap-3">
                <Pulsante stile="pericolo" onClick={() => setScelta({ richiesta: r, tipo: 'APPROVA' })}>
                  {r.approvata ? 'Completa la cancellazione' : 'Approva e cancella'}
                </Pulsante>
                {!r.approvata && <Pulsante stile="contorno" onClick={() => setScelta({ richiesta: r, tipo: 'RIFIUTA' })}>Rifiuta</Pulsante>}
              </div>
            )}
          </div>
        </article>
      ))}
      {scelta && <Finestra richiesta={scelta.richiesta} suFatto={aggiorna} suChiudi={() => setScelta(null)} />}
    </>
  );
}

function ModaleApprova({ richiesta, suFatto, suChiudi }) {
  const { utente } = useAuth();
  const [operatoreId, setOperatoreId] = useOperatore();
  const [confermato, setConfermato] = useState(false);
  const [fase, setFase] = useState(null);
  const [finita, setFinita] = useState(false);
  const azione = useAzione();
  const { richiestaId, certificati } = richiesta;

  const cancella = async (evento) => {
    evento.preventDefault();
    const riuscita = await azione.esegui(async () => {
      setFase('PREPARA');
      // Si può ripetere: se la firma era stata rifiutata, restituisce di nuovo i certificati rimasti.
      const { certificateIds } = await approvaGdpr(richiestaId, operatoreId.trim());
      for (let i = 0; i < certificateIds.length; i += MAX_PER_TRANSAZIONE) {
        await eseguiTransazione({
          metodo: 'burnForGDPR',
          argomenti: [certificateIds.slice(i, i + MAX_PER_TRANSAZIONE)],
          wallet: utente.walletAddress,
          registra: (txHash) => registraTxGdpr(richiestaId, txHash),
          annulla: (causa) => annullaTxGdpr(richiestaId, causa),
          suFase: setFase,
        });
      }
      setFase('REGISTRA');
      const completa = await attendiFinche(async () => (await elencaGdpr()).find((r) => r.richiestaId === richiestaId)?.stato === 'COMPLETATA');
      return completa
        ? 'Cancellazione completata: dati, chiave e file sono stati distrutti.'
        : 'Certificati cancellati dalla blockchain: la distruzione dei file si completerà da sola.';
    });
    setFase(null);
    setFinita(riuscita);
    suFatto();
  };

  return (
    <Modale titolo="Approva la cancellazione" suChiudi={suChiudi} bloccata={azione.inCorso}>
      <Esito azione={azione} />
      {finita ? (
        <Pulsante className="w-full" onClick={suChiudi}>Chiudi</Pulsante>
      ) : (
        <form onSubmit={cancella} className="space-y-4">
          <Avviso tipo="attenzione"><p>Stai per distruggere <strong>per sempre</strong> {certificati.length} {certificati.length === 1 ? 'certificato' : 'certificati'}: {certificati.map((c) => c.titoloStudio).join(', ')}.</p></Avviso>
          <CampoOperatore valore={operatoreId} suCambio={setOperatoreId} disabled={azione.inCorso} />
          <label className="flex items-start gap-3">
            <input type="checkbox" required className="checkbox checkbox-error mt-0.5" checked={confermato} onChange={(e) => setConfermato(e.target.checked)} disabled={azione.inCorso} />
            <span>Ho controllato che non ci siano obblighi di legge che impongono di conservarli.</span>
          </label>
          <FaseTransazione fase={fase} />
          <Pulsante type="submit" stile="pericolo" className="w-full" attesa={azione.inCorso}>Cancella con MetaMask</Pulsante>
        </form>
      )}
    </Modale>
  );
}

function ModaleRifiuta({ richiesta, suFatto, suChiudi }) {
  const [operatoreId, setOperatoreId] = useOperatore();
  const [motivazione, setMotivazione] = useState('');
  const azione = useAzione();

  const rifiuta = async (evento) => {
    evento.preventDefault();
    const riuscita = await azione.esegui(async () => {
      await rifiutaGdpr(richiesta.richiestaId, { motivazione: motivazione.trim(), operatoreId: operatoreId.trim() });
      await suFatto();
    });
    if (riuscita) suChiudi();
  };

  return (
    <Modale titolo="Rifiuta la cancellazione" suChiudi={suChiudi} bloccata={azione.inCorso}>
      <form onSubmit={rifiuta} className="space-y-4">
        <Campo come="textarea" required rows={3} etichetta="Motivo del rifiuto" value={motivazione} onChange={(e) => setMotivazione(e.target.value)} maxLength={2000}
          aiuto="Lo studente lo leggerà. Esempio: art. 17(3)(b) GDPR, obbligo legale di conservazione." />
        <CampoOperatore valore={operatoreId} suCambio={setOperatoreId} />
        <Esito azione={azione} />
        <Pulsante type="submit" className="w-full" attesa={azione.inCorso}>Conferma il rifiuto</Pulsante>
      </form>
    </Modale>
  );
}
