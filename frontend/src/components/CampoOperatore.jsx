import { Campo } from './Campo.jsx';

export function CampoOperatore({ valore, suCambio, disabled }) {
  return (
    <Campo
      etichetta="La tua matricola"
      aiuto="Serve per sapere quale operatore dell’ateneo ha eseguito l’operazione."
      value={valore}
      onChange={(e) => suCambio(e.target.value)}
      placeholder="es. MAT-0042"
      maxLength={50}
      disabled={disabled}
      required
    />
  );
}
