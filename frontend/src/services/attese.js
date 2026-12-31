// Dopo una transazione il Backend aggiorna il database quando legge l'evento: si controlla ogni 3 secondi (§5.6).
const OGNI_MS = 3000;
const MASSIMO_MS = 90_000;

/**
 * Ripete "controlla" finché restituisce un valore vero.
 * @returns {Promise<any>} il valore, oppure null se il tempo è finito (l'operazione è riuscita: manca solo l'aggiornamento)
 */
export async function attendiFinche(controlla) {
  const fine = Date.now() + MASSIMO_MS;
  while (Date.now() < fine) {
    const valore = await controlla().catch(() => null); // un errore momentaneo non interrompe l'attesa
    if (valore) return valore;
    await new Promise((ok) => setTimeout(ok, OGNI_MS));
  }
  return null;
}
