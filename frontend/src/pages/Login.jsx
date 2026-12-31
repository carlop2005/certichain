// UC-12: accesso con la firma del wallet (EIP-4361).
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Avviso } from '../components/Avviso.jsx';
import { Esito } from '../components/Esito.jsx';
import { PaginaScura, Riquadro } from '../components/PaginaScura.jsx';
import { Pulsante } from '../components/Pulsante.jsx';
import { useAzione } from '../components/useAzione.js';
import { AREA, useAuth } from '../context/AuthContext.jsx';
import { login, profilo, richiediNonce } from '../services/api.js';
import { collega, firmaTesto, metamaskPresente } from '../services/metamask.js';

const PROFILI = {
  TITOLARE: { nome: 'Studente', icona: '🎓' },
  ISSUER: { nome: 'Università', icona: '🏛️' },
  GARANTE: { nome: 'Garante', icona: '🛡️' },
};

export function Login() {
  const { utente, avviso, accedi } = useAuth();
  const [scelto, setScelto] = useState('TITOLARE');
  const azione = useAzione();
  if (utente) return <Navigate to={AREA[utente.ruolo]} replace />;

  const entra = (scegliAccount) =>
    azione.esegui(async () => {
      const wallet = await collega({ scegliAccount });
      const { messaggio } = await richiediNonce(wallet);
      const sessione = await login(wallet, await firmaTesto(messaggio, wallet));
      accedi(sessione);
      if (sessione.utente.ruolo === 'ISSUER') {
        const completo = await profilo().catch(() => sessione.utente); // aggiunge il nome dell'ateneo
        accedi({ ...sessione, utente: completo });
      }
    });

  return (
    <PaginaScura titolo="Accesso a CertiChain" sottotitolo="Non serve una password: si entra firmando un messaggio gratuito con MetaMask.">
      {avviso && <Avviso tipo="attenzione"><p>{avviso}</p></Avviso>}
      {!metamaskPresente() && (
        <Avviso tipo="attenzione">
          <p>MetaMask non è installato in questo browser. Si scarica da <a className="font-semibold underline" href="https://metamask.io">metamask.io</a>.</p>
        </Avviso>
      )}
      <Riquadro>
        <div role="group" aria-label="Chi sei?" className="grid grid-cols-3 gap-3">
          {Object.entries(PROFILI).map(([ruolo, { nome, icona }]) => (
            <button
              key={ruolo}
              type="button"
              aria-pressed={scelto === ruolo}
              onClick={() => setScelto(ruolo)}
              className={`btn h-auto flex-col gap-1 py-3 normal-case ${scelto === ruolo ? 'btn-primary' : 'border-slate-600 bg-slate-800 text-slate-100'}`}
            >
              <span aria-hidden="true">{icona}</span>
              {nome}
            </button>
          ))}
        </div>
        <Esito azione={azione} />
        <Pulsante stile="metamask" className="w-full" attesa={azione.inCorso} onClick={() => entra(false)}>
          Accedi con MetaMask
        </Pulsante>
        <Pulsante stile="leggero" className="w-full text-slate-200 hover:text-slate-900" disabled={azione.inCorso} onClick={() => entra(true)}>
          Usa un altro account MetaMask
        </Pulsante>
      </Riquadro>
      <Riquadro>
        <PrimoAccesso ruolo={scelto} />
      </Riquadro>
    </PaginaScura>
  );
}

function PrimoAccesso({ ruolo }) {
  if (ruolo === 'GARANTE') {
    return <p className="text-sm text-slate-300">I Garanti sono stabiliti alla nascita del Consorzio: non è prevista una registrazione.</p>;
  }
  if (ruolo === 'ISSUER') {
    return (
      <>
        <p className="text-sm text-slate-300">Il tuo ateneo non è ancora accreditato? La richiesta viene votata dai Garanti.</p>
        <Link to="/accreditamento" className="btn btn-outline w-full border-slate-500 text-slate-100 hover:text-slate-900">Richiedi l’accreditamento</Link>
      </>
    );
  }
  return (
    <>
      <p className="text-sm text-slate-300">È la prima volta che usi CertiChain, oppure hai perso il wallet?</p>
      <Link to="/registrazione" className="btn btn-outline w-full border-slate-500 text-slate-100 hover:text-slate-900">Crea il tuo account</Link>
      <Link to="/recovery" className="btn btn-ghost w-full text-cyan-300 hover:text-slate-900">Ho perso il wallet</Link>
    </>
  );
}
