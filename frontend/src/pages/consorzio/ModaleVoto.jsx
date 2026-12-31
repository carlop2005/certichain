import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { Esito } from '../../components/Esito.jsx';
import { Modale } from '../../components/Modale.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { votaProposta } from '../../services/api.js';
import { firmaVoto } from '../../services/governance.js';
import { TIPI } from './descrizioni.js';

/** Voto di un Garante: una firma EIP-712 gratuita, che poi il Backend porta sulla blockchain. */
export function ModaleVoto({ rotta, proposta, voto, suVotato, suChiudi }) {
  const { utente } = useAuth();
  const [motivazione, setMotivazione] = useState('');
  const azione = useAzione();
  const favorevole = voto === 'APPROVE';
  const conMotivo = !favorevole && proposta.tipoAzione === 'CANCELLAZIONE_GDPR';

  const vota = async (evento) => {
    evento.preventDefault();
    const riuscito = await azione.esegui(async () => {
      const firmaEIP712 = await firmaVoto(proposta, favorevole, utente.walletAddress);
      await votaProposta(rotta, proposta.propostaId, { voto, firmaEIP712, ...(conMotivo && { motivazione: motivazione.trim() }) });
      await suVotato();
    });
    if (riuscito) suChiudi();
  };

  return (
    <Modale titolo={favorevole ? 'Voto favorevole' : 'Voto contrario'} suChiudi={suChiudi} bloccata={azione.inCorso}>
      <form onSubmit={vota} className="space-y-4">
        <p>{TIPI[proposta.tipoAzione]} — <strong>{proposta.ente.denominazioneUfficiale}</strong></p>
        <Avviso tipo="info"><p>MetaMask ti mostrerà i dati della proposta: controllali prima di firmare. La firma è gratuita e il voto non si può cambiare.</p></Avviso>
        {conMotivo && <Campo come="textarea" required rows={3} etichetta="Motivo" value={motivazione} onChange={(e) => setMotivazione(e.target.value)} maxLength={2000} aiuto="Lo studente lo leggerà se la richiesta viene respinta." />}
        <Esito azione={azione} />
        <Pulsante type="submit" stile={favorevole ? 'primario' : 'pericolo'} className="w-full" attesa={azione.inCorso}>
          {favorevole ? 'Firma e approva' : 'Firma e respingi'}
        </Pulsante>
      </form>
    </Modale>
  );
}
