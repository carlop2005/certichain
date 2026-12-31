// UC-11: creazione dell'account dello studente.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avviso } from '../../components/Avviso.jsx';
import { Esito } from '../../components/Esito.jsx';
import { PaginaScura, Riquadro } from '../../components/PaginaScura.jsx';
import { PassoSpid } from '../../components/PassoSpid.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { associaWallet, verificaIdentita } from '../../services/api.js';
import { testoErrore } from '../../services/errori.js';
import { indirizzo } from '../../services/formati.js';
import { firmaPossesso } from '../../services/messaggi.js';
import { collega } from '../../services/metamask.js';
import { dimenticaIdentita, identitaSpid } from '../../services/spid.js';

export function Registrazione() {
  const [identita] = useState(identitaSpid);
  const [controllo, setControllo] = useState({ ok: false, errore: '' });
  const [creato, setCreato] = useState(null);
  const azione = useAzione();
  const asserzione = identita?.asserzione;

  useEffect(() => {
    if (!asserzione) return undefined;
    let attivo = true;
    verificaIdentita(asserzione).then(
      () => attivo && setControllo({ ok: true, errore: '' }),
      (problema) => attivo && setControllo({ ok: false, errore: testoErrore(problema) })
    );
    return () => {
      attivo = false;
    };
  }, [asserzione]);

  const registra = () =>
    azione.esegui(async () => {
      const wallet = await collega({ scegliAccount: true });
      const { emessoIl, firma } = await firmaPossesso({ operazione: 'REGISTRAZIONE', wallet, riferimento: identita.jti });
      await associaWallet({ asserzioneSpid: asserzione, walletAddress: wallet, emessoIl, firmaPossesso: firma });
      dimenticaIdentita();
      setCreato(wallet);
    });

  if (creato) {
    return (
      <PaginaScura titolo="Account creato" sottotitolo="Ora l’ateneo può emettere i tuoi certificati.">
        <Riquadro>
          <Avviso tipo="successo"><p>Wallet collegato:</p><p className="font-mono text-xs break-all">{indirizzo(creato)}</p></Avviso>
          <p className="text-sm text-slate-300">Conserva la frase segreta di MetaMask in un posto sicuro e non darla mai a nessuno, nemmeno a noi.</p>
          <Link to="/login" className="btn btn-primary w-full">Vai all’accesso</Link>
        </Riquadro>
      </PaginaScura>
    );
  }

  return (
    <PaginaScura titolo="Crea il tuo account" sottotitolo="Due passaggi: ti identifichi e colleghi un wallet.">
      <Riquadro aria-labelledby="passo-1">
        <h2 id="passo-1" className="font-bold">1. Identificati</h2>
        {!asserzione && (
          <>
            {identita?.errore && <Avviso tipo="errore"><p>{identita.errore}</p></Avviso>}
            <PassoSpid />
          </>
        )}
        {asserzione && !controllo.errore && <Avviso tipo="successo"><p>Identità verificata: <strong>{identita.nome} {identita.cognome}</strong></p></Avviso>}
        {controllo.errore && (
          <>
            <Avviso tipo="errore"><p>{controllo.errore}</p></Avviso>
            <div className="flex flex-wrap gap-3">
              <Link to="/login" className="btn btn-primary">Accedi</Link>
              <Link to="/recovery" className="btn btn-outline border-slate-500 text-slate-100 hover:text-slate-900">Ho perso il wallet</Link>
            </div>
          </>
        )}
      </Riquadro>
      <Riquadro aria-labelledby="passo-2">
        <h2 id="passo-2" className="font-bold">2. Collega un wallet nuovo</h2>
        <Avviso tipo="attenzione">
          <p>Usa un account MetaMask <strong>nuovo e dedicato</strong> solo ai tuoi titoli di studio. La blockchain è pubblica: con un wallet che usi già, chiunque potrebbe collegare i tuoi titoli alle altre tue operazioni.</p>
        </Avviso>
        <Esito azione={azione} />
        <Pulsante stile="metamask" className="w-full" disabled={!controllo.ok} attesa={azione.inCorso} onClick={registra}>
          Scegli l’account e firma con MetaMask
        </Pulsante>
      </Riquadro>
    </PaginaScura>
  );
}
