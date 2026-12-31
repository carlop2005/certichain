// UC-09: esito della verifica pubblica. Funzione separata dalla grafica, così si può provare con i test.

/** Esiti possibili, nell'ordine obbligatorio di §6.6. L'errore di rete si gestisce prima, nella pagina. */
export const ESITI = {
  INESISTENTE: { tipo: 'errore', etichetta: 'Inesistente', titolo: 'Certificato inesistente' },
  NON_VERIFICABILE: { tipo: 'neutro', etichetta: 'Non verificabile', titolo: 'Certificato non più verificabile' },
  ALTERATO: { tipo: 'errore', etichetta: 'PDF alterato', titolo: 'PDF alterato rispetto all’originale' },
  REVOCATO: { tipo: 'errore', etichetta: 'Revocato', titolo: 'Certificato REVOCATO dall’ateneo' },
  COMPROMESSO: { tipo: 'attenzione', etichetta: 'Non attendibile', titolo: 'Emesso con chiavi compromesse: non attendibile' },
  VALIDO: { tipo: 'successo', etichetta: 'Valido', titolo: 'VALIDO' },
};

const REVOKED = 2;
const BURNED_GDPR = 3;

/**
 * @param {Awaited<ReturnType<import('./letturaChain.js').leggiCertificatoOnChain>>} certificato
 * @param {string | null} hashCalcolato null se non è stato caricato alcun PDF
 * @returns {keyof ESITI}
 */
export function valutaEsito(certificato, hashCalcolato) {
  if (!certificato) return 'INESISTENTE';
  if (certificato.stato === BURNED_GDPR) return 'NON_VERIFICABILE';
  if (hashCalcolato && hashCalcolato !== certificato.saltedHash) return 'ALTERATO';
  if (certificato.stato === REVOKED) return 'REVOCATO';
  if (certificato.compromissione !== 0 && certificato.emesso > certificato.compromissione) return 'COMPROMESSO';
  return 'VALIDO';
}
