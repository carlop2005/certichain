// UC-08: lo studente dimostra di possedere il certificato. Serve MetaMask, ma non il login né il Backend.
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { Esito } from '../../components/Esito.jsx';
import { PaginaScura, Riquadro } from '../../components/PaginaScura.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { FORMATO_ID, FORMATO_NONCE, nonceCasuale } from '../../services/cripto.js';
import { ErroreWallet } from '../../services/errori.js';
import { leggiProprietario } from '../../services/letturaChain.js';
import { collega } from '../../services/metamask.js';
import { creaProva } from '../../services/provaPossesso.js';

function datiDalLink() {
  const parametri = new URLSearchParams(window.location.hash.slice(1));
  const id = parametri.get('id') ?? '';
  const sfida = parametri.get('sfida') ?? '';
  return { id: FORMATO_ID.test(id) ? id : '', sfida: FORMATO_NONCE.test(sfida) ? sfida : '' };
}

export function ProvaPossesso() {
  const [{ id, sfida }, setDati] = useState(datiDalLink);
  const [prova, setProva] = useState('');
  const [copiata, setCopiata] = useState(false);
  const azione = useAzione();
  const cambia = (campo) => (e) => setDati((prima) => ({ ...prima, [campo]: e.target.value.trim().toLowerCase() }));

  const crea = (evento) => {
    evento.preventDefault();
    setProva('');
    setCopiata(false);
    azione.esegui(async () => {
      if (!FORMATO_ID.test(id)) throw new ErroreWallet('DATI', 'L’identificativo del certificato non è scritto bene.');
      if (sfida && !FORMATO_NONCE.test(sfida)) throw new ErroreWallet('DATI', 'Il codice sfida deve avere 32 caratteri (cifre e lettere da a a f).');
      const wallet = await collega();
      const proprietario = await leggiProprietario(id);
      if (!proprietario) throw new ErroreWallet('DATI', 'Questo certificato non esiste sulla blockchain oppure è stato cancellato.');
      if (proprietario.toLowerCase() !== wallet.toLowerCase()) {
        throw new ErroreWallet('DATI', 'L’account attivo in MetaMask non possiede questo certificato: cambia account e riprova.');
      }
      setProva(await creaProva({ certificateId: id, nonce: sfida || nonceCasuale(), wallet }));
    });
  };

  const copia = async () => {
    await navigator.clipboard.writeText(prova);
    setCopiata(true);
  };

  return (
    <PaginaScura titolo="Dimostra che il titolo è tuo" sottotitolo="Firmi gratis un codice con MetaMask. La prova vale 5 minuti e non contiene dati personali.">
      <Riquadro come="form" onSubmit={crea}>
        <Campo scuro required etichetta="Identificativo del certificato" value={id} onChange={cambia('id')} placeholder="0x…" className="font-mono" autoComplete="off" spellCheck={false} />
        <Campo scuro etichetta="Codice sfida" value={sfida} onChange={cambia('sfida')} className="font-mono" autoComplete="off" spellCheck={false}
          aiuto="Te lo dà chi vuole verificare il titolo. Se manca ne creiamo uno noi, ma la prova è più debole." />
        <Esito azione={azione} />
        <Pulsante type="submit" stile="metamask" className="w-full" attesa={azione.inCorso}>Firma con MetaMask</Pulsante>
      </Riquadro>
      {prova && (
        <Riquadro>
          <Avviso tipo="successo"><p>Prova creata. Invia questo testo a chi te l’ha chiesta, separato dal PDF, entro 5 minuti.</p></Avviso>
          <textarea readOnly aria-label="Prova di possesso" rows={9} value={prova} className="textarea w-full border-slate-600 bg-slate-950 font-mono text-xs text-slate-100" />
          <Pulsante className="w-full" onClick={copia}>{copiata ? 'Copiata' : 'Copia la prova'}</Pulsante>
        </Riquadro>
      )}
    </PaginaScura>
  );
}
