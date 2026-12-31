// UC-01: un ateneo chiede di entrare nel Consorzio.
import { useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { Esito } from '../../components/Esito.jsx';
import { PaginaScura, Riquadro } from '../../components/PaginaScura.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { useAzione } from '../../components/useAzione.js';
import { richiediAccreditamento } from '../../services/api.js';
import { data } from '../../services/formati.js';
import { firmaPossesso } from '../../services/messaggi.js';
import { collega } from '../../services/metamask.js';

const VUOTO = { denominazioneUfficiale: '', codiceAteneo: '', contattoIstituzionale: '' };

export function Accreditamento() {
  const [dati, setDati] = useState(VUOTO);
  const azione = useAzione();
  const cambia = (campo) => (e) => setDati((prima) => ({ ...prima, [campo]: e.target.value }));

  const invia = (evento) => {
    evento.preventDefault();
    azione.esegui(async () => {
      const wallet = await collega({ scegliAccount: true });
      const codiceAteneo = dati.codiceAteneo.trim().toUpperCase();
      const { emessoIl, firma } = await firmaPossesso({ operazione: 'ACCREDITAMENTO', wallet, riferimento: codiceAteneo });
      const { dataScadenza } = await richiediAccreditamento({
        denominazioneUfficiale: dati.denominazioneUfficiale.trim(),
        codiceAteneo,
        contattoIstituzionale: dati.contattoIstituzionale.trim(),
        walletAddress: wallet,
        emessoIl,
        firmaPossesso: firma,
      });
      setDati(VUOTO);
      return `Richiesta inviata. I Garanti hanno tempo fino al ${data(dataScadenza)} per votare: riceverai l’esito via PEC. Se è positivo potrai accedere con lo stesso account.`;
    });
  };

  return (
    <PaginaScura titolo="Accredita il tuo ateneo" sottotitolo="La richiesta viene votata dai Garanti del Consorzio.">
      <Riquadro come="form" onSubmit={invia}>
        <Campo scuro required etichetta="Nome ufficiale dell’ateneo" value={dati.denominazioneUfficiale} onChange={cambia('denominazioneUfficiale')} maxLength={200}
          aiuto="Sarà scritto sulla blockchain e mostrato in ogni verifica: non si può più cambiare." />
        <Campo scuro required etichetta="Codice dell’ateneo" value={dati.codiceAteneo} onChange={cambia('codiceAteneo')} maxLength={20} placeholder="es. UNISA"
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,19}" title="Lettere, cifre, punto, trattino; senza spazi" className="uppercase" />
        <Campo scuro required etichetta="Indirizzo PEC" type="email" value={dati.contattoIstituzionale} onChange={cambia('contattoIstituzionale')} maxLength={254} placeholder="protocollo@pec.ateneo.it" />
        <Avviso tipo="attenzione"><p>Usa un account MetaMask istituzionale, non personale. Firmerà tutti i certificati dell’ateneo.</p></Avviso>
        <Esito azione={azione} />
        <Pulsante type="submit" stile="metamask" className="w-full" attesa={azione.inCorso}>Scegli l’account, firma e invia</Pulsante>
      </Riquadro>
    </PaginaScura>
  );
}
