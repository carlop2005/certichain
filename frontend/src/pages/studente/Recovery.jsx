// UC-05: lo studente ha perso il wallet e chiede di spostare i certificati su uno nuovo.
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { BadgeStato } from '../../components/BadgeStato.jsx';
import { Esito } from '../../components/Esito.jsx';
import { PaginaScura, Riquadro } from '../../components/PaginaScura.jsx';
import { PassoSpid } from '../../components/PassoSpid.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { apriRecovery, statoRecovery } from '../../services/api.js';
import { dataOra } from '../../services/formati.js';
import { firmaPossesso } from '../../services/messaggi.js';
import { collega } from '../../services/metamask.js';
import { dimenticaIdentita, identitaSpid } from '../../services/spid.js';

export function Recovery() {
  const [identita, setIdentita] = useState(identitaSpid);
  const [pratica, setPratica] = useState(null);
  const stato = useAzione();
  const apertura = useAzione();
  const occupato = stato.inCorso || apertura.inCorso;

  const controlla = () => stato.esegui(async () => setPratica(await statoRecovery(identita.asserzione)));

  const apri = () =>
    apertura.esegui(async () => {
      const wallet = await collega({ scegliAccount: true });
      const { emessoIl, firma } = await firmaPossesso({ operazione: 'RECOVERY', wallet, riferimento: identita.jti });
      const esito = await apriRecovery({ asserzioneSpid: identita.asserzione, nuovoWallet: wallet, emessoIl, firmaNuovoWallet: firma });
      dimenticaIdentita(); // l'asserzione è stata consumata
      setIdentita(null);
      return `Richiesta inviata: ${esito.certificatiDaRiemettere} certificati da spostare. Quando gli atenei avranno finito potrai accedere con il nuovo wallet.`;
    });

  return (
    <PaginaScura titolo="Hai perso il wallet?" sottotitolo="Dopo aver controllato chi sei, gli atenei spostano i tuoi certificati su un wallet nuovo.">
      <Esito azione={apertura} />
      {!identita?.asserzione ? (
        <Riquadro>
          <h2 className="font-bold">Identificati</h2>
          {identita?.errore && <Avviso tipo="errore"><p>{identita.errore}</p></Avviso>}
          <p className="text-sm text-slate-300">Serve sia per aprire una richiesta sia per sapere a che punto è.</p>
          <PassoSpid />
        </Riquadro>
      ) : (
        <>
          <Avviso tipo="successo"><p>Identità verificata: <strong>{identita.nome} {identita.cognome}</strong></p></Avviso>
          <Riquadro aria-labelledby="titolo-nuova">
            <h2 id="titolo-nuova" className="font-bold">Nuova richiesta</h2>
            <p className="text-sm text-slate-300">Crea in MetaMask un account nuovo, mai usato in CertiChain. Poi sceglilo e firma.</p>
            <Pulsante stile="metamask" className="w-full" attesa={apertura.inCorso} disabled={occupato} onClick={apri}>
              Scegli il nuovo account e firma
            </Pulsante>
          </Riquadro>
          <Riquadro aria-labelledby="titolo-stato">
            <h2 id="titolo-stato" className="font-bold">Hai già una richiesta aperta?</h2>
            <Pulsante className="w-full" attesa={stato.inCorso} disabled={occupato} onClick={controlla}>Controlla a che punto è</Pulsante>
            <Esito azione={stato} />
            {pratica && (
              <div role="status" className="space-y-2 rounded-lg border border-slate-600 bg-slate-950 p-4 text-sm">
                <p className="flex items-center justify-between gap-2">Aperta il {dataOra(pratica.dataRichiesta)} <BadgeStato stato={pratica.stato} /></p>
                <p>Certificati spostati: <strong>{pratica.riemessi} di {pratica.totali}</strong></p>
                {pratica.stato === 'COMPLETATA' && <p>Puoi accedere con il nuovo wallet.</p>}
              </div>
            )}
          </Riquadro>
        </>
      )}
    </PaginaScura>
  );
}
