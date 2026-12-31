// UC-10: chi mostra il certificato ne è davvero il titolare? Anche qui niente Backend e niente MetaMask.
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { Codice } from '../../components/Codice.jsx';
import { Riquadro } from '../../components/PaginaScura.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { nonceCasuale } from '../../services/cripto.js';
import { testoErrore } from '../../services/errori.js';
import { verificaProva } from '../../services/provaPossesso.js';

export function ControllaPossesso({ certificateId }) {
  const [sfida, setSfida] = useState(null);
  const [testo, setTesto] = useState('');
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState('');
  const [esito, setEsito] = useState(null);

  const controlla = async (evento) => {
    evento.preventDefault();
    setInCorso(true);
    setErrore('');
    setEsito(null);
    try {
      setEsito(await verificaProva({ testo, certificateId, nonceAtteso: sfida }));
    } catch (problema) {
      setErrore(`Controllo non riuscito, riprova. ${testoErrore(problema)}`);
    } finally {
      setInCorso(false);
    }
  };

  return (
    <Riquadro come="form" onSubmit={controlla} aria-labelledby="titolo-possesso">
      <h2 id="titolo-possesso" className="text-lg font-bold">Vuoi sapere se la persona è davvero il titolare?</h2>
      <p className="text-sm text-slate-300">
        Un PDF si può copiare. Manda al candidato un codice sfida: solo chi possiede il wallet del certificato può firmarlo.
      </p>
      {sfida ? (
        <div className="space-y-2 rounded-lg border border-slate-600 bg-slate-950 p-4 text-sm">
          <p><strong>1.</strong> Invia questo indirizzo al candidato:</p>
          <p><Codice intero valore={`${window.location.origin}/prova-possesso#id=${certificateId}&sfida=${sfida}`} nome="indirizzo per il candidato" /></p>
          <p>Codice sfida: <Codice intero valore={sfida} nome="codice sfida" /></p>
          <p><strong>2.</strong> Incolla qui sotto il testo che ti manda. Vale 5 minuti.</p>
        </div>
      ) : (
        <Pulsante stile="scuro" className="w-full" onClick={() => setSfida(nonceCasuale())}>Crea un codice sfida</Pulsante>
      )}
      <Campo scuro required come="textarea" rows={4} etichetta="Prova ricevuta dal candidato" value={testo} onChange={(e) => setTesto(e.target.value)}
        placeholder={'{ "payload": { … }, "firmaEIP712": "0x…" }'} className="font-mono text-xs" spellCheck={false} />
      <Pulsante type="submit" className="w-full" attesa={inCorso}>Controlla la prova</Pulsante>
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      {esito && !esito.valida && <Avviso tipo="errore"><p className="font-bold">Prova NON valida</p><p>{esito.motivo}</p></Avviso>}
      {esito?.valida && (
        <Avviso tipo="successo">
          <p className="font-bold">Titolarità confermata: chi ha firmato possiede il certificato.</p>
        </Avviso>
      )}
      {esito?.debole && <Avviso tipo="attenzione"><p>Prova più debole: per una garanzia piena genera tu il codice sfida.</p></Avviso>}
    </Riquadro>
  );
}
