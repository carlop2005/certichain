// UC-03: emissione di un certificato. Impronta, cifratura e QR li fa il Backend (D-01); qui si firma il conio con MetaMask.
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { CampoOperatore } from '../../components/CampoOperatore.jsx';
import { Codice } from '../../components/Codice.jsx';
import { Esito } from '../../components/Esito.jsx';
import { FaseTransazione } from '../../components/FaseTransazione.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { Testata } from '../../components/Testata.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useOperatore } from '../../components/useOperatore.js';
import { MAX_PDF_MB } from '../../config.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { annullaEmissione, cercaStudente, leggiCertificato, preparaEmissione, registraTxEmissione } from '../../services/api.js';
import { attendiFinche } from '../../services/attese.js';
import { eseguiTransazione } from '../../services/contratto.js';
import { ErroreBackend } from '../../services/errori.js';

export function Emissione() {
  const { utente } = useAuth();
  const precedente = useLocation().state?.precedente; // certificato revocato da sostituire (UC-04)
  const [cf, setCf] = useState('');
  const [studente, setStudente] = useState(null);
  const [titoloStudio, setTitoloStudio] = useState(precedente?.titoloStudio ?? '');
  const [dataConseguimento, setDataConseguimento] = useState(precedente?.dataConseguimento?.slice(0, 10) ?? '');
  const [pdf, setPdf] = useState(null);
  const [operatoreId, setOperatoreId] = useOperatore();
  const [fase, setFase] = useState(null);
  const [emesso, setEmesso] = useState(null);
  const ricerca = useAzione();
  const azione = useAzione();

  const cerca = (evento) => {
    evento.preventDefault();
    setStudente(null);
    ricerca.esegui(async () => {
      const trovato = await cercaStudente(cf.trim().toUpperCase());
      if (precedente && trovato.titolareId !== precedente.titolare.id) {
        throw new ErroreBackend({ codice: 'STUDENTE_DIVERSO', messaggio: 'Il certificato da sostituire appartiene a un altro studente.' });
      }
      setStudente(trovato);
    });
  };

  const emetti = async (evento) => {
    evento.preventDefault();
    await azione.esegui(async () => {
      if (pdf.size > MAX_PDF_MB * 1024 * 1024) throw new ErroreBackend({ codice: 'PDF_NON_VALIDO', messaggio: `Il PDF supera ${MAX_PDF_MB} MB.` });
      setFase('PREPARA');
      const { certificateId, saltedHash, studentWallet, deadline } = await preparaEmissione({
        pdf,
        titolareId: studente.titolareId,
        studentWallet: studente.walletAddress,
        titoloStudio: titoloStudio.trim(),
        dataConseguimento,
        operatoreId: operatoreId.trim(),
        previousCertificateId: precedente?.certificateId,
      });
      await eseguiTransazione({
        metodo: 'mintSBT',
        argomenti: [studentWallet, certificateId, saltedHash, deadline],
        wallet: utente.walletAddress,
        registra: (txHash) => registraTxEmissione(certificateId, txHash),
        annulla: (causa) => annullaEmissione(certificateId, causa),
        suFase: setFase,
      });
      setFase('REGISTRA');
      const pronto = await attendiFinche(async () => (await leggiCertificato(certificateId)).stato === 'VALID');
      setEmesso({ certificateId, pronto });
    });
    setFase(null);
  };

  if (emesso) {
    return (
      <>
        <Testata titolo="Certificato emesso">Registrato sulla blockchain a nome di {studente.nome} {studente.cognome}.</Testata>
        <Avviso tipo="successo">
          <p className="font-medium">{emesso.pronto ? 'Lo studente può già scaricarlo dalla sua area.' : 'La blockchain ha confermato: l’archivio si aggiornerà tra poco.'}</p>
          <p>Identificativo: <Codice valore={emesso.certificateId} nome="identificativo" /></p>
        </Avviso>
        <div className="flex flex-wrap gap-3">
          <Link to="../certificati" relative="path" className="btn btn-primary">Vai ai certificati</Link>
          <button type="button" onClick={() => window.location.assign(window.location.pathname)} className="btn btn-outline">Emettine un altro</button>
        </div>
      </>
    );
  }

  return (
    <>
      <Testata titolo="Emetti un certificato">Il PDF viene cifrato e la sua impronta registrata sulla blockchain. In fondo al documento si aggiunge una pagina con il QR code.</Testata>
      {precedente && <Avviso tipo="info"><p>Stai sostituendo il certificato revocato <strong>{precedente.titoloStudio}</strong> di {precedente.titolare.nome} {precedente.titolare.cognome}.</p></Avviso>}
      <form onSubmit={cerca} className="card border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body gap-4">
          <h2 className="card-title text-lg">1. Trova lo studente</h2>
          <Campo required etichetta="Codice fiscale" value={cf} onChange={(e) => setCf(e.target.value)} minLength={16} maxLength={16} className="font-mono uppercase" autoComplete="off" disabled={azione.inCorso}
            aiuto="Lo studente deve essersi già registrato su CertiChain." />
          <Esito azione={ricerca} />
          <Pulsante type="submit" attesa={ricerca.inCorso} disabled={azione.inCorso}>Cerca</Pulsante>
          {studente && <Avviso tipo="successo"><p>Trovato: <strong>{studente.nome} {studente.cognome}</strong> — wallet <Codice valore={studente.walletAddress} nome="wallet" /></p></Avviso>}
        </div>
      </form>
      <form onSubmit={emetti} className="card border border-base-300 bg-base-100 shadow-sm">
        <fieldset disabled={!studente || azione.inCorso} className="card-body gap-4">
          <legend className="sr-only">Dati del certificato</legend>
          <h2 className="card-title text-lg">2. Dati del titolo</h2>
          {!studente && <p className="text-sm">Prima trova lo studente.</p>}
          <Campo required etichetta="Titolo di studio" value={titoloStudio} onChange={(e) => setTitoloStudio(e.target.value)} maxLength={300} placeholder="es. Laurea Magistrale in Informatica" />
          <Campo required etichetta="Data di conseguimento" type="date" value={dataConseguimento} onChange={(e) => setDataConseguimento(e.target.value)} />
          <Campo required etichetta={`PDF del certificato (massimo ${MAX_PDF_MB} MB)`} type="file" accept="application/pdf" onChange={(e) => setPdf(e.target.files[0] ?? null)}
            aiuto="Non deve essere protetto da password." />
          <CampoOperatore valore={operatoreId} suCambio={setOperatoreId} />
          <Esito azione={azione} />
          <FaseTransazione fase={fase} />
          <Pulsante type="submit" stile="metamask" attesa={azione.inCorso}>Emetti e firma con MetaMask</Pulsante>
        </fieldset>
      </form>
    </>
  );
}
