import { Avviso } from '../../components/Avviso.jsx';
import { BadgeStato } from '../../components/BadgeStato.jsx';
import { Codice } from '../../components/Codice.jsx';
import { Dati } from '../../components/Dati.jsx';
import { Esito } from '../../components/Esito.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { riapriAzione, rieseguiProposta } from '../../services/api.js';
import { dataOra, indirizzo } from '../../services/formati.js';
import { TIPI } from './descrizioni.js';

const TENTATIVI_MASSIMI = 3; // dopo il terzo il relayer si ferma e serve un Garante (§5.4)

export function SchedaProposta({ rotta, proposta: p, suVoto, suCambio }) {
  const azione = useAzione();
  const votabile = p.stato === 'PENDING' && !p.votoEspresso;
  const bloccata = p.stato === 'APPROVED' && p.tentativiInvio >= TENTATIVI_MASSIMI;
  const riapribile = p.stato === 'REJECTED' && p.richiestaId;

  const riprova = () =>
    azione.esegui(async () => {
      await rieseguiProposta(rotta, p.propostaId);
      await suCambio();
      return 'Nuovo tentativo avviato.';
    });
  const riapri = () =>
    azione.esegui(async () => {
      await riapriAzione({ tipoAzione: p.tipoAzione, richiestaId: p.richiestaId, enteId: p.ente.id });
      await suCambio();
      return 'Nuova votazione aperta.';
    });

  return (
    <article data-proposta={p.propostaId} className="card border border-base-300 bg-base-100 shadow-md">
      <div className="card-body gap-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm text-base-content/75">{TIPI[p.tipoAzione]}</p>
            <h2 className="card-title text-lg">{p.ente.denominazioneUfficiale}</h2>
          </div>
          <BadgeStato stato={p.stato} />
        </div>
        <Dati
          voci={[
            ['Codice ateneo', p.ente.codiceAteneo],
            ['PEC', p.ente.contattoIstituzionale],
            ['Wallet dell’ateneo', <Codice key="w" valore={indirizzo(p.ente.walletAddress)} nome="wallet" />],
            ['Motivazione', p.motivazione],
            ['Chiavi compromesse dal', p.dataCompromissione && dataOra(p.dataCompromissione)],
            ['Certificati', p.certificateIds && <span key="c" className="flex flex-col items-end">{p.certificateIds.map((id) => <Codice key={id} valore={id} nome="identificativo" />)}</span>],
            ['Nuovo wallet', p.nuovoWallet && <Codice key="n" valore={indirizzo(p.nuovoWallet)} nome="nuovo wallet" />],
            ['Aperta il', dataOra(p.dataCreazione)],
            ['Si vota fino al', p.stato === 'PENDING' ? dataOra(p.dataScadenza) : null],
            ['Transazione', p.txHash && <Codice key="t" valore={p.txHash} nome="transazione" />],
          ]}
        />
        <div className="space-y-1">
          <p className="flex justify-between text-sm">
            <span>Favorevoli: <strong>{p.votiFavorevoli}</strong> (ne servono {p.sogliaQuorum} su {p.numeroGaranti})</span>
            <span>Contrari: <strong>{p.votiContrari}</strong></span>
          </p>
          <progress className="progress progress-primary w-full" value={p.votiFavorevoli} max={p.sogliaQuorum} aria-label="Voti favorevoli raccolti"></progress>
        </div>
        {p.votoEspresso && <p className="text-sm">Hai votato: <strong>{p.votoEspresso === 'APPROVE' ? 'favorevole' : 'contrario'}</strong></p>}
        {bloccata && <Avviso tipo="errore"><p>L’invio alla blockchain è fallito {p.tentativiInvio} volte. {p.ultimoErrore}</p></Avviso>}
        <Esito azione={azione} />
        {votabile && (
          <div className="flex gap-3">
            <Pulsante className="flex-1" onClick={() => suVoto('APPROVE')}>Approva</Pulsante>
            <Pulsante stile="contorno" className="flex-1" onClick={() => suVoto('REJECT')}>Respingi</Pulsante>
          </div>
        )}
        {bloccata && <Pulsante attesa={azione.inCorso} onClick={riprova}>Riprova l’esecuzione</Pulsante>}
        {riapribile && <Pulsante stile="contorno" attesa={azione.inCorso} onClick={riapri}>Riapri la votazione</Pulsante>}
      </div>
    </article>
  );
}
