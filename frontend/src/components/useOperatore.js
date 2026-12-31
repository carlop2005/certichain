import { useState } from 'react';

const CHIAVE = 'certichain.operatore';

/** Matricola dell'operatore (D-10): si scrive una volta e resta fino alla chiusura della scheda. */
export function useOperatore() {
  const [operatoreId, setOperatoreId] = useState(() => sessionStorage.getItem(CHIAVE) ?? '');
  const cambia = (valore) => {
    sessionStorage.setItem(CHIAVE, valore);
    setOperatoreId(valore);
  };
  return [operatoreId, cambia];
}
