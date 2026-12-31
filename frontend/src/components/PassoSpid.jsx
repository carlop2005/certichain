import { vaiASpid } from '../services/spid.js';
import { Pulsante } from './Pulsante.jsx';

/** Pulsante di identificazione. Deve essere chiaro che è una simulazione, senza loghi ufficiali (§1.3). */
export function PassoSpid({ contesto, disabled }) {
  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-yellow-300 px-3 py-2 text-center text-sm font-bold text-stone-900">SIMULAZIONE — non è SPID</p>
      <Pulsante stile="scuro" className="w-full" disabled={disabled} onClick={() => vaiASpid(contesto)}>
        Identificati con SPID/CIE (simulato)
      </Pulsante>
    </div>
  );
}
