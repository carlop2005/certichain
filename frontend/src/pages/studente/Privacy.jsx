// UC-06: diritto all'oblio. Lo studente chiede agli atenei di cancellare certificati e dati.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avviso } from '../../components/Avviso.jsx';
import { BadgeStato } from '../../components/BadgeStato.jsx';
import { Caricamento } from '../../components/Caricamento.jsx';
import { Dati } from '../../components/Dati.jsx';
import { Esito } from '../../components/Esito.jsx';
import { PassoSpid } from '../../components/PassoSpid.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { Testata } from '../../components/Testata.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useElenco } from '../../components/useElenco.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { apriGdpr, elencaCertificati, elencaGdpr } from '../../services/api.js';
import { dataOra, indirizzo } from '../../services/formati.js';
import { dimenticaIdentita, identitaSpid } from '../../services/spid.js';

export function Privacy() {
  const { utente } = useAuth();
  const certificati = useElenco(elencaCertificati);
  const richieste = useElenco(elencaGdpr);
  const [identita, setIdentita] = useState(identitaSpid);
  const [tipo, setTipo] = useState(identita?.contesto?.tipo ?? 'TUTTI');
  const [enteIds, setEnteIds] = useState(identita?.contesto?.enteIds ?? []);
  const [confermato, setConfermato] = useState(false);
  const azione = useAzione();

  // Un ateneo compare una volta sola, anche se ha emesso più certificati.
  const atenei = [...new Map((certificati.elementi ?? []).map((c) => [c.ente.id, c.ente])).values()];
  const sceltaFatta = atenei.length > 0 && (tipo === 'TUTTI' || enteIds.length > 0);
  const scegliEnte = (id) => setEnteIds((prima) => (prima.includes(id) ? prima.filter((altro) => altro !== id) : [...prima, id]));

  const invia = () =>
    azione.esegui(async () => {
      const ambito = tipo === 'TUTTI' ? { tipo } : { tipo, enteIds };
      await apriGdpr({ asserzioneSpid: identita.asserzione, ambito });
      dimenticaIdentita();
      setIdentita(null);
      setConfermato(false);
      await richieste.aggiorna();
      return 'Richiesta inviata. Ogni ateneo deve rispondere entro 72 ore.';
    });

  return (
    <>
      <Testata titolo="Profilo e privacy">Il tuo wallet e il diritto alla cancellazione dei dati (art. 17 GDPR).</Testata>
      <section className="card border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body gap-3">
          <h2 className="card-title text-lg">Il tuo wallet</h2>
          <p className="font-mono text-sm break-all">{indirizzo(utente.walletAddress)}</p>
          <p className="text-sm">Lo hai perso o non è più sicuro? <Link to="/recovery" className="link link-primary">Sposta i certificati su un wallet nuovo</Link>.</p>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border-2 border-red-700 bg-base-100 p-6" aria-labelledby="titolo-cancella">
        <h2 id="titolo-cancella" className="text-lg font-bold">Chiedi la cancellazione</h2>
        <p className="text-sm">
          I certificati verranno distrutti <strong>per sempre</strong>: non potrai più scaricarli e nessuno potrà più verificarli. Se non te ne resta
          nemmeno uno, viene eliminato anche il tuo account.
        </p>
        <Esito azione={azione} />
        {certificati.elementi && atenei.length === 0 && <p className="text-sm font-medium">Non hai certificati da cancellare.</p>}
        {atenei.length > 0 && (
          <>
            <fieldset className="space-y-2" disabled={azione.inCorso}>
              <legend className="font-medium">1. Che cosa vuoi cancellare?</legend>
              <label className="flex items-center gap-3">
                <input type="radio" name="ambito" className="radio radio-sm" checked={tipo === 'TUTTI'} onChange={() => setTipo('TUTTI')} />
                Tutti i certificati di tutti gli atenei
              </label>
              <label className="flex items-center gap-3">
                <input type="radio" name="ambito" className="radio radio-sm" checked={tipo === 'ATENEI'} onChange={() => setTipo('ATENEI')} />
                Solo quelli di alcuni atenei
              </label>
              {tipo === 'ATENEI' &&
                atenei.map((ente) => (
                  <label key={ente.id} className="ml-8 flex items-center gap-3">
                    <input type="checkbox" className="checkbox checkbox-sm" checked={enteIds.includes(ente.id)} onChange={() => scegliEnte(ente.id)} />
                    {ente.denominazioneUfficiale}
                  </label>
                ))}
            </fieldset>
            <div className="space-y-2">
              <p className="font-medium">2. Conferma la tua identità</p>
              {identita?.errore && <Avviso tipo="errore"><p>{identita.errore}</p></Avviso>}
              {identita?.asserzione ? (
                <Avviso tipo="successo"><p>Identità verificata: <strong>{identita.nome} {identita.cognome}</strong></p></Avviso>
              ) : (
                <PassoSpid contesto={{ tipo, enteIds }} disabled={!sceltaFatta} />
              )}
            </div>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="checkbox checkbox-error mt-0.5" checked={confermato} onChange={(e) => setConfermato(e.target.checked)} />
              <span>Ho capito che la cancellazione è definitiva.</span>
            </label>
            <Pulsante stile="pericolo" className="w-full" disabled={!identita?.asserzione || !confermato || !sceltaFatta} attesa={azione.inCorso} onClick={invia}>
              Invia la richiesta di cancellazione
            </Pulsante>
          </>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="titolo-richieste">
        <h2 id="titolo-richieste" className="text-lg font-bold">Le tue richieste</h2>
        {richieste.errore && <Avviso tipo="errore"><p>{richieste.errore}</p></Avviso>}
        {!richieste.elementi && !richieste.errore && <Caricamento />}
        {richieste.elementi?.length === 0 && <p className="text-sm">Nessuna richiesta.</p>}
        {richieste.elementi?.map((r) => (
          <article key={r.richiestaId} className="space-y-3 rounded-xl border border-base-300 bg-base-100 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">{r.ente.denominazioneUfficiale}</h3>
              <BadgeStato stato={r.stato} />
            </div>
            <Dati
              voci={[
                ['Inviata il', dataOra(r.dataRichiesta)],
                ['Risposta entro', r.stato === 'PENDING' ? dataOra(r.dataLimite) : null],
                ['Chiusa il', r.dataEvasione && dataOra(r.dataEvasione)],
                ['Certificati', r.certificati.length],
              ]}
            />
            {r.motivazioneRifiuto && <Avviso tipo="attenzione"><p><strong>Motivo del rifiuto:</strong> {r.motivazioneRifiuto}</p></Avviso>}
          </article>
        ))}
      </section>
    </>
  );
}
