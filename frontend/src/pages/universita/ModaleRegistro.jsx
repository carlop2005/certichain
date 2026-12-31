import { useEffect, useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Caricamento } from '../../components/Caricamento.jsx';
import { Codice } from '../../components/Codice.jsx';
import { Modale } from '../../components/Modale.jsx';
import { elencaAudit } from '../../services/api.js';
import { testoErrore } from '../../services/errori.js';
import { dataOra } from '../../services/formati.js';

const AZIONI = {
  PREPARA_EMISSIONE: 'Emissione preparata',
  EMISSIONE_CONFERMATA: 'Emissione confermata dalla blockchain',
  RICHIESTA_REVOCA: 'Revoca richiesta',
  REVOCA_CONFERMATA: 'Revoca confermata dalla blockchain',
  APPROVA_RECOVERY: 'Recupero wallet approvato',
  RIEMISSIONE_CONFERMATA: 'Spostato sul nuovo wallet',
  APPROVA_GDPR: 'Cancellazione approvata',
  RIFIUTA_GDPR: 'Cancellazione rifiutata',
  CANCELLAZIONE_CONFERMATA: 'Cancellazione confermata dalla blockchain',
};

/** Chi ha fatto che cosa, e quando, su un certificato. */
export function ModaleRegistro({ certificato, suChiudi }) {
  const [voci, setVoci] = useState(null);
  const [errore, setErrore] = useState('');
  const { certificateId, txHash } = certificato;

  useEffect(() => {
    let attivo = true;
    elencaAudit(certificateId).then(
      (elementi) => attivo && setVoci(elementi),
      (problema) => attivo && setErrore(testoErrore(problema))
    );
    return () => {
      attivo = false;
    };
  }, [certificateId]);

  return (
    <Modale titolo="Registro delle operazioni" suChiudi={suChiudi}>
      <p className="text-sm">Transazione di emissione: <Codice valore={txHash} nome="transazione" /></p>
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      {!voci && !errore && <Caricamento />}
      <ol className="space-y-2">
        {voci?.map((voce, i) => (
          <li key={i} className="rounded-lg bg-base-200/60 p-3 text-sm">
            <span className="font-medium">{AZIONI[voce.azione] ?? voce.azione}</span>
            <span className="block text-base-content/75">{dataOra(voce.timestamp)}{voce.operatoreId && ` — operatore ${voce.operatoreId}`}</span>
          </li>
        ))}
      </ol>
    </Modale>
  );
}
