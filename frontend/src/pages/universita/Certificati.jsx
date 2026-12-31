// Elenco dei certificati dell'ateneo, con revoca (UC-04) e registro delle operazioni.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avviso } from '../../components/Avviso.jsx';
import { BadgeStato } from '../../components/BadgeStato.jsx';
import { Caricamento } from '../../components/Caricamento.jsx';
import { Codice } from '../../components/Codice.jsx';
import { Dati } from '../../components/Dati.jsx';
import { Filtri } from '../../components/Filtri.jsx';
import { Testata } from '../../components/Testata.jsx';
import { Vuoto } from '../../components/Vuoto.jsx';
import { useElenco } from '../../components/useElenco.js';
import { elencaCertificati } from '../../services/api.js';
import { data, giorno } from '../../services/formati.js';
import { ModaleRegistro } from './ModaleRegistro.jsx';
import { ModaleRevoca } from './ModaleRevoca.jsx';

const FILTRI = [['TUTTI', 'Tutti'], ['VALID', 'Validi'], ['REVOKED', 'Revocati'], ['PRELIMINARE', 'In emissione'], ['BURNED_GDPR', 'Cancellati']];

export function Certificati() {
  const { elementi, errore, aggiorna } = useElenco(elencaCertificati);
  const [filtro, setFiltro] = useState('TUTTI');
  const [daRevocare, setDaRevocare] = useState(null);
  const [registro, setRegistro] = useState(null);

  const visibili = elementi?.filter((c) => filtro === 'TUTTI' || c.stato === filtro);
  const sostituiti = new Set(elementi?.map((c) => c.previousCertificateId));

  return (
    <>
      <Testata titolo="Certificati emessi" azioni={<Link to="../emissione" relative="path" className="btn btn-primary">+ Emetti certificato</Link>}>
        Tutti i titoli emessi dal tuo ateneo.
      </Testata>
      <Filtri etichetta="Filtra per stato" opzioni={FILTRI} scelto={filtro} suScelta={setFiltro} />
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      {!elementi && !errore && <Caricamento />}
      {visibili?.length === 0 && <Vuoto>Nessun certificato da mostrare.</Vuoto>}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {visibili?.map((c) => (
          <article key={c.certificateId} data-certificato={c.certificateId} className="card border border-base-300 bg-base-100 shadow-md">
            <div className="card-body gap-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="card-title text-lg">{c.titoloStudio ?? 'Dati cancellati'}</h2>
                <BadgeStato stato={c.stato} />
              </div>
              <Dati
                voci={[
                  ['Studente', c.titolare && `${c.titolare.nome} ${c.titolare.cognome}`],
                  ['Conseguito il', c.dataConseguimento && giorno(c.dataConseguimento)],
                  ['Emesso il', c.dataEmissione && data(c.dataEmissione)],
                  ['Identificativo', <Codice key="id" valore={c.certificateId} nome="identificativo" />],
                  ['Motivo della revoca', c.motivoRevoca],
                  ['Sostituisce', c.previousCertificateId && <Codice key="prec" valore={c.previousCertificateId} nome="identificativo sostituito" />],
                ]}
              />
              {c.stato === 'PRELIMINARE' && <p className="text-sm">In attesa della blockchain. Se l’emissione non è stata completata, sparirà da sola entro 35 minuti.</p>}
              {c.revocaInCorso && <p className="text-sm font-medium">Revoca in corso.</p>}
              <div className="mt-auto flex flex-wrap gap-2">
                <button type="button" onClick={() => setRegistro(c)} className="btn btn-outline btn-sm">Registro operazioni</button>
                {c.stato === 'VALID' && !c.revocaInCorso && (
                  <button type="button" onClick={() => setDaRevocare(c)} className="btn btn-outline btn-error btn-sm">Revoca</button>
                )}
                {c.stato === 'REVOKED' && !sostituiti.has(c.certificateId) && (
                  <Link to="../emissione" relative="path" state={{ precedente: c }} className="btn btn-primary btn-sm">Emetti quello corretto</Link>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
      {daRevocare && <ModaleRevoca certificato={daRevocare} suChiudi={() => setDaRevocare(null)} suRevocato={aggiorna} />}
      {registro && <ModaleRegistro certificato={registro} suChiudi={() => setRegistro(null)} />}
    </>
  );
}
