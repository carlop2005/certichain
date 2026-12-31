// UC-04: revoca di un certificato.
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { CampoOperatore } from '../../components/CampoOperatore.jsx';
import { Esito } from '../../components/Esito.jsx';
import { FaseTransazione } from '../../components/FaseTransazione.jsx';
import { Modale } from '../../components/Modale.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useOperatore } from '../../components/useOperatore.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { annullaRevoca, avviaRevoca, leggiCertificato, registraTxRevoca } from '../../services/api.js';
import { attendiFinche } from '../../services/attese.js';
import { eseguiTransazione } from '../../services/contratto.js';

export function ModaleRevoca({ certificato, suChiudi, suRevocato }) {
  const { utente } = useAuth();
  const { certificateId, titoloStudio, titolare } = certificato;
  const [operatoreId, setOperatoreId] = useOperatore();
  const [motivazione, setMotivazione] = useState('');
  const [fase, setFase] = useState(null);
  const [finita, setFinita] = useState(false);
  const azione = useAzione();

  const revoca = async (evento) => {
    evento.preventDefault();
    const riuscita = await azione.esegui(async () => {
      setFase('PREPARA');
      await avviaRevoca(certificateId, { motivazione: motivazione.trim(), operatoreId: operatoreId.trim() });
      await eseguiTransazione({
        metodo: 'revoke',
        argomenti: [certificateId],
        wallet: utente.walletAddress,
        registra: (txHash) => registraTxRevoca(certificateId, txHash),
        annulla: (causa) => annullaRevoca(certificateId, causa),
        suFase: setFase,
      });
      setFase('REGISTRA');
      await attendiFinche(async () => (await leggiCertificato(certificateId)).stato === 'REVOKED');
      return 'Certificato revocato. Ogni verifica lo mostrerà come non valido.';
    });
    setFase(null);
    setFinita(riuscita);
    suRevocato();
  };

  return (
    <Modale titolo="Revoca il certificato" suChiudi={suChiudi} bloccata={azione.inCorso}>
      <p>{titoloStudio} — {titolare.nome} {titolare.cognome}</p>
      <Esito azione={azione} />
      {finita ? (
        <Pulsante className="w-full" onClick={suChiudi}>Chiudi</Pulsante>
      ) : (
        <form onSubmit={revoca} className="space-y-4">
          <Avviso tipo="attenzione"><p>La revoca è <strong>definitiva</strong>: non si può annullare. Se c’era un errore potrai emettere un certificato corretto.</p></Avviso>
          <Campo come="textarea" required rows={3} etichetta="Motivo" value={motivazione} onChange={(e) => setMotivazione(e.target.value)} maxLength={2000} disabled={azione.inCorso}
            aiuto="Resta nell’archivio dell’ateneo: non viene scritto sulla blockchain." />
          <CampoOperatore valore={operatoreId} suCambio={setOperatoreId} disabled={azione.inCorso} />
          <FaseTransazione fase={fase} />
          <Pulsante type="submit" stile="pericolo" className="w-full" attesa={azione.inCorso}>Revoca con MetaMask</Pulsante>
        </form>
      )}
    </Modale>
  );
}
