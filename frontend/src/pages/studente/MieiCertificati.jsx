// UC-07: lo studente vede e scarica i propri certificati. Il PDF arriva cifrato e si apre solo nel browser.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avviso } from '../../components/Avviso.jsx';
import { BadgeStato } from '../../components/BadgeStato.jsx';
import { Caricamento } from '../../components/Caricamento.jsx';
import { Codice } from '../../components/Codice.jsx';
import { Dati } from '../../components/Dati.jsx';
import { Esito } from '../../components/Esito.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { Testata } from '../../components/Testata.jsx';
import { Vuoto } from '../../components/Vuoto.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useElenco } from '../../components/useElenco.js';
import { elencaCertificati, scaricaCertificato } from '../../services/api.js';
import { daBase64, decifraPdf } from '../../services/cripto.js';
import { data, giorno } from '../../services/formati.js';

function salvaFile(byte, nome) {
  const url = URL.createObjectURL(new Blob([byte], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function MieiCertificati() {
  const { elementi, errore } = useElenco(elencaCertificati);
  const [inScarico, setInScarico] = useState(null);
  const azione = useAzione();

  const scarica = async (certificateId) => {
    setInScarico(certificateId);
    await azione.esegui(async () => {
      const { encryptedPDF, aesKey, nomeFile } = await scaricaCertificato(certificateId);
      salvaFile(await decifraPdf(daBase64(encryptedPDF), daBase64(aesKey)), nomeFile);
      return `Scaricato: ${nomeFile}. Non modificarlo e non salvarlo di nuovo con altri programmi: la verifica fallirebbe.`;
    });
    setInScarico(null);
  };

  return (
    <>
      <Testata titolo="I miei certificati">Scarica il PDF da consegnare, oppure dimostra che il titolo è tuo.</Testata>
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      <Esito azione={azione} />
      {!elementi && !errore && <Caricamento />}
      {elementi?.length === 0 && <Vuoto>Non hai ancora certificati. Comunica il tuo codice fiscale alla segreteria: li emette l’ateneo.</Vuoto>}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {elementi?.map((c) => (
          <article key={c.certificateId} className={`card border bg-base-100 shadow-md ${c.stato === 'REVOKED' ? 'border-error' : 'border-base-300'}`}>
            <div className="card-body gap-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="card-title text-lg">{c.titoloStudio}</h2>
                <BadgeStato stato={c.stato} />
              </div>
              <Dati
                voci={[
                  ['Ateneo', c.ente.denominazioneUfficiale],
                  ['Conseguito il', giorno(c.dataConseguimento)],
                  ['Emesso il', data(c.dataEmissione)],
                  ['Identificativo', <Codice key="id" valore={c.certificateId} nome="identificativo" />],
                ]}
              />
              {c.stato === 'VALID' ? (
                <div className="mt-auto flex flex-col gap-2">
                  <Pulsante attesa={inScarico === c.certificateId} disabled={Boolean(inScarico)} onClick={() => scarica(c.certificateId)}>Scarica il PDF</Pulsante>
                  <Link to={`/prova-possesso#id=${c.certificateId}`} className="btn btn-outline">Dimostra che è tuo</Link>
                </div>
              ) : (
                <p className="mt-auto text-sm">L’ateneo ha revocato questo certificato: non si può più scaricare. Per il motivo contatta l’ateneo.</p>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
