// UC-09: verifica pubblica. Funziona senza account, senza MetaMask e con il Backend spento:
// qui è VIETATO importare services/api.js (D-18).
import { useCallback, useEffect, useState } from 'react';
import { Avviso } from '../../components/Avviso.jsx';
import { Campo } from '../../components/Campo.jsx';
import { PaginaScura, Riquadro } from '../../components/PaginaScura.jsx';
import { Pulsante } from '../../components/Pulsante.jsx';
import { FORMATO_ID, calcolaSaltedHash, criptoDisponibile } from '../../services/cripto.js';
import { testoErrore } from '../../services/errori.js';
import { leggiCertificatoOnChain } from '../../services/letturaChain.js';
import { leggiLink } from '../../services/linkVerifica.js';
import { leggiQrDalPdf } from '../../services/qr.js';
import { valutaEsito } from '../../services/verifica.js';
import { ControllaPossesso } from './ControllaPossesso.jsx';
import { RisultatoVerifica } from './RisultatoVerifica.jsx';

const VUOTO = { id: '', salt: '' };

export function Verifica() {
  const [codici, setCodici] = useState(() => leggiLink(window.location.hash) ?? VUOTO);
  const [pdf, setPdf] = useState(null);
  const [inCorso, setInCorso] = useState(false);
  const [errore, setErrore] = useState('');
  const [risultato, setRisultato] = useState(null);

  const verifica = useCallback(async ({ id, salt, pdf: byte }) => {
    setErrore('');
    setRisultato(null);
    if (!FORMATO_ID.test(id)) return setErrore('L’identificativo deve iniziare con 0x e avere altri 64 caratteri (cifre e lettere da a a f).');
    if (byte && !FORMATO_ID.test(salt)) return setErrore('Per controllare il PDF serve anche il Salt, stampato nell’ultima pagina.');
    setInCorso(true);
    try {
      const [certificato, hash] = await Promise.all([leggiCertificatoOnChain(id), byte ? calcolaSaltedHash(byte, salt) : null]);
      setRisultato({ id, certificato, conPdf: Boolean(byte), esito: valutaEsito(certificato, hash) });
    } catch (problema) {
      // Errore di rete: MAI confonderlo con un certificato inesistente (§6.6).
      setErrore(`Verifica non riuscita, riprova. ${testoErrore(problema)}`);
    } finally {
      setInCorso(false);
    }
  }, []);

  // Arrivo dal QR inquadrato con il telefono: modalità "solo QR".
  useEffect(() => {
    const daLink = () => {
      const letti = leggiLink(window.location.hash);
      if (!letti) return;
      setCodici(letti);
      setPdf(null);
      verifica(letti);
    };
    const primo = setTimeout(daLink);
    window.addEventListener('hashchange', daLink);
    return () => {
      clearTimeout(primo);
      window.removeEventListener('hashchange', daLink);
    };
  }, [verifica]);

  const scegliFile = async (evento) => {
    const [file] = evento.target.files;
    setErrore('');
    setRisultato(null);
    setPdf(null);
    if (!file) return;
    setInCorso(true);
    const byte = new Uint8Array(await file.arrayBuffer());
    const letti = await leggiQrDalPdf(byte);
    setInCorso(false);
    setPdf(byte);
    if (letti?.salt) {
      setCodici(letti);
      await verifica({ ...letti, pdf: byte });
    } else {
      setCodici(VUOTO);
      setErrore('Nell’ultima pagina non c’è un QR code CertiChain leggibile. Se conosci identificativo e Salt, scrivili qui sotto.');
    }
  };

  const cambia = (campo) => (evento) => {
    setCodici((prima) => ({ ...prima, [campo]: evento.target.value.trim().toLowerCase() }));
    setRisultato(null);
  };

  return (
    <PaginaScura larga titolo="Verifica un certificato" sottotitolo="Gratis e senza registrazione. Il PDF resta sul tuo computer: non viene inviato a nessuno.">
      {!criptoDisponibile() && (
        <Avviso tipo="attenzione"><p>Questo indirizzo non è sicuro: per verificare un PDF apri il sito con https:// oppure da localhost.</p></Avviso>
      )}
      <Riquadro
        come="form"
        onSubmit={(evento) => {
          evento.preventDefault();
          verifica({ ...codici, pdf });
        }}
      >
        <Campo scuro required={!codici.id} etichetta="Carica il PDF del certificato" type="file" accept="application/pdf" onChange={scegliFile}
          aiuto="È il modo più sicuro: controlla che nel documento non sia cambiata nemmeno una virgola." />
        <details className="space-y-4" open={Boolean(codici.id) || Boolean(errore)}>
          <summary className="cursor-pointer text-sm font-medium text-cyan-300">Inserisci i codici a mano</summary>
          <Campo scuro required etichetta="Identificativo (certificateId)" value={codici.id} onChange={cambia('id')} placeholder="0x…" className="font-mono" autoComplete="off" spellCheck={false} />
          <Campo scuro required={Boolean(pdf)} etichetta="Salt" value={codici.salt} onChange={cambia('salt')} placeholder="0x…" className="font-mono" autoComplete="off" spellCheck={false} />
        </details>
        <Pulsante type="submit" className="w-full" attesa={inCorso}>{inCorso ? 'Verifica in corso…' : 'Verifica'}</Pulsante>
      </Riquadro>
      {errore && <Avviso tipo="errore"><p>{errore}</p></Avviso>}
      {risultato && <RisultatoVerifica {...risultato} />}
      {risultato?.esito === 'VALIDO' && <ControllaPossesso key={risultato.id} certificateId={risultato.id} />}
    </PaginaScura>
  );
}
