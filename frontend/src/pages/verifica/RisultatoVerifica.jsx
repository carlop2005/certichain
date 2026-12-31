import { Codice } from '../../components/Codice.jsx';
import { dataOra, indirizzo } from '../../services/formati.js';
import { ESITI } from '../../services/verifica.js';

const STILI = {
  successo: { riquadro: 'border-emerald-500 bg-emerald-950/60', segno: '✓', badge: 'badge-success' },
  errore: { riquadro: 'border-red-500 bg-red-950/60', segno: '✕', badge: 'badge-error' },
  attenzione: { riquadro: 'border-amber-500 bg-amber-950/60', segno: '!', badge: 'badge-warning' },
  neutro: { riquadro: 'border-slate-500 bg-slate-800', segno: '–', badge: 'badge-neutral' },
};

const SPIEGAZIONI = {
  INESISTENTE: 'Sulla blockchain non esiste alcun certificato con questo identificativo.',
  NON_VERIFICABILE: 'Questo certificato non può più essere verificato.',
  ALTERATO: 'Il file caricato non è quello emesso dall’ateneo: è stato modificato, oppure il Salt è sbagliato.',
  REVOCATO: 'L’ateneo ha annullato questo certificato dopo averlo emesso.',
  COMPROMESSO: 'È stato emesso dopo il furto delle chiavi dell’ateneo: potrebbe essere falso. Contatta l’ateneo.',
};

/** Riquadro con l'esito di UC-09. "conPdf" è falso quando si è controllato solo il codice. */
export function RisultatoVerifica({ id, certificato, conPdf, esito }) {
  const { tipo, etichetta, titolo } = ESITI[esito];
  const { riquadro, segno, badge } = STILI[tipo];
  const mostraDati = certificato && !['NON_VERIFICABILE', 'ALTERATO'].includes(esito);
  return (
    <section aria-live="polite" data-esito={esito} className={`space-y-3 rounded-xl border-2 p-6 ${riquadro}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold"><span aria-hidden="true">{segno} </span>{titolo}</h2>
        <span className={`badge ${badge}`}>{etichetta}</span>
      </div>
      {SPIEGAZIONI[esito] && <p>{SPIEGAZIONI[esito]}</p>}
      {mostraDati && (
        <dl className="space-y-1 text-sm">
          <div><dt className="inline font-semibold">Ateneo: </dt><dd className="inline">{certificato.denominazione}</dd></div>
          <div><dt className="inline font-semibold">Emesso il: </dt><dd className="inline">{dataOra(certificato.emesso * 1000)}</dd></div>
          <div><dt className="inline font-semibold">Wallet dell’ateneo: </dt><dd className="inline"><Codice valore={indirizzo(certificato.indirizzoEnte)} nome="indirizzo" /></dd></div>
        </dl>
      )}
      {esito === 'VALIDO' && conPdf && <p>Il PDF è identico a quello emesso dall’ateneo.</p>}
      {!conPdf && certificato && esito !== 'NON_VERIFICABILE' && <p className="font-medium text-amber-200">Per verificare l’integrità carica il PDF originale.</p>}
      <p className="text-sm">Identificativo: <Codice valore={id} nome="identificativo" /></p>
    </section>
  );
}
