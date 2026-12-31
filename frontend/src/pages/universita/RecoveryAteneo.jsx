// UC-05, lato ateneo: sposta i certificati dello studente sul nuovo wallet, con una transazione per certificato.
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { BadgeStato } from '../../components/BadgeStato.jsx';
import { CampoOperatore } from '../../components/CampoOperatore.jsx';
import { Caricamento } from '../../components/Caricamento.jsx';
import { Codice } from '../../components/Codice.jsx';
import { Dati } from '../../components/Dati.jsx';
import { Esito } from '../../components/Esito.jsx';
import { FaseTransazione } from '../../components/FaseTransazione.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { Testata } from '../../components/Testata.jsx';
import { Vuoto } from '../../components/Vuoto.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useElenco } from '../../components/useElenco.js';
import { useOperatore } from '../../components/useOperatore.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { annullaTxRecovery, approvaRecovery, elencaRecovery, registraTxRecovery } from '../../services/api.js';
import { attendiFinche } from '../../services/attese.js';
import { eseguiTransazione } from '../../services/contratto.js';
import { dataOra, indirizzo } from '../../services/formati.js';

export function RecoveryAteneo() {
  const { utente } = useAuth();
  const { elementi, errore, aggiorna } = useElenco(elencaRecovery);
  const [operatoreId, setOperatoreId] = useOperatore();
  const [inLavorazione, setInLavorazione] = useState(null);
  const [passo, setPasso] = useState({ fase: null, dettaglio: '' });
  const azione = useAzione();

  const riemetti = async (richiestaId) => {
    setInLavorazione(richiestaId);
    await azione.esegui(async () => {
      setPasso({ fase: 'PREPARA', dettaglio: '' });
      // Si può ripetere: se una riemissione si era interrotta, restituisce solo i certificati rimasti.
      const { nuovoWallet, certificateIds } = await approvaRecovery(richiestaId, operatoreId.trim());
      for (const [i, certificateId] of certificateIds.entries()) {
        await eseguiTransazione({
          metodo: 'burnAndReissueSBT',
          argomenti: [certificateId, nuovoWallet],
          wallet: utente.walletAddress,
          registra: (txHash) => registraTxRecovery(richiestaId, certificateId, txHash),
          annulla: (causa) => annullaTxRecovery(richiestaId, certificateId, causa),
          suFase: (fase) => setPasso({ fase, dettaglio: `(certificato ${i + 1} di ${certificateIds.length})` }),
        });
      }
      setPasso({ fase: 'REGISTRA', dettaglio: '' });
      await attendiFinche(async () => {
        const pratica = (await elencaRecovery()).find((r) => r.richiestaId === richiestaId);
        return !pratica || pratica.certificati.every((c) => c.riemesso);
      });
      return `Spostati ${certificateIds.length} certificati sul nuovo wallet.`;
    });
    setPasso({ fase: null, dettaglio: '' });
    setInLavorazione(null);
    await aggiorna();
  };

  return (
    <>
      <Testata titolo="Recupero wallet">Studenti che hanno perso il wallet. La loro identità è già stata verificata: tu sposti i certificati del tuo ateneo.</Testata>
      <CampoOperatore valore={operatoreId} suCambio={setOperatoreId} disabled={azione.inCorso} />
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      <Esito azione={azione} />
      <FaseTransazione {...passo} />
      {!elementi && !errore && <Caricamento />}
      {elementi?.length === 0 && <Vuoto>Nessuna richiesta di recupero.</Vuoto>}
      {elementi?.map((r) => {
        const mancanti = r.certificati.filter((c) => !c.riemesso).length;
        const aperta = ['PENDING', 'IN_CORSO'].includes(r.stato);
        return (
          <article key={r.richiestaId} data-richiesta={r.richiestaId} className="card border border-base-300 bg-base-100 shadow-sm">
            <div className="card-body gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="card-title text-lg">{r.titolare.nome} {r.titolare.cognome}</h2>
                <BadgeStato stato={r.stato} />
              </div>
              <Dati
                voci={[
                  ['Codice fiscale', r.titolare.codiceFiscale],
                  ['Richiesta del', dataOra(r.dataRichiesta)],
                  ['Vecchio wallet', <Codice key="v" valore={indirizzo(r.vecchioWallet)} nome="vecchio wallet" />],
                  ['Nuovo wallet', <Codice key="n" valore={indirizzo(r.nuovoWallet)} nome="nuovo wallet" />],
                ]}
              />
              <ul className="space-y-1 text-sm">
                {r.certificati.map((c) => (
                  <li key={c.certificateId} className="flex justify-between gap-4 border-b border-base-200 py-1">
                    <span>{c.titoloStudio ?? 'Certificato cancellato'}</span>
                    <span className="font-medium">{c.riemesso ? '✓ Spostato' : 'Da spostare'}</span>
                  </li>
                ))}
              </ul>
              {aperta && mancanti > 0 && (
                <Pulsante disabled={!operatoreId.trim() || azione.inCorso} attesa={inLavorazione === r.richiestaId} onClick={() => riemetti(r.richiestaId)}>
                  Approva e sposta {mancanti} {mancanti === 1 ? 'certificato' : 'certificati'} con MetaMask
                </Pulsante>
              )}
              {r.stato === 'IN_CORSO' && mancanti === 0 && <p className="text-sm">Il tuo ateneo ha finito: si attendono gli altri.</p>}
            </div>
          </article>
        );
      })}
    </>
  );
}
