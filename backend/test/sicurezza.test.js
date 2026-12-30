// Regole trasversali: permessi di ogni rotta e /health.
import { expect, test } from 'vitest';
import { ambiente, api, creaAteneo, creaStudente, preparaAmbiente, tokenGarante } from './aiuti.js';

preparaAmbiente();

const ID = `0x${'ab'.repeat(32)}`;
const UUID = '5f0c6f1e-6d0a-4a57-9f0e-1c2d3e4f5a6b';
const G = 'GARANTE';
const I = 'ISSUER';
const T = 'TITOLARE';

// Tabelle dei ruoli di §5.4–§5.8.
const ROTTE = [
  ...['/accreditation', '/revocation', '/consortium-actions'].flatMap((base) => [
    ['GET', base, [G]], ['GET', `${base}/${ID}`, [G]], ['POST', `${base}/${ID}/vote`, [G]], ['POST', `${base}/${ID}/execute`, [G]],
  ]),
  ['GET', '/issuers', [G]], ['POST', '/revocation', [G]], ['POST', '/consortium-actions', [G]],
  ['GET', '/students?cf=RSSMRA00A01H703X', [I]], ['POST', '/certificates/prepare', [I]], ['POST', `/certificates/${ID}/tx`, [I]],
  ['POST', `/certificates/${ID}/rollback`, [I]], ['GET', '/certificates', [I, T]], ['GET', `/certificates/${ID}`, [I, T]],
  ['GET', `/certificates/${ID}/audit`, [I]], ['POST', `/certificates/${ID}/revoke`, [I]], ['POST', `/certificates/${ID}/revoke/tx`, [I]],
  ['POST', `/certificates/${ID}/revoke/rollback`, [I]], ['GET', `/certificates/${ID}/download`, [T]],
  ['GET', '/recovery', [I, G]], ['GET', `/recovery/${UUID}`, [I, G]], ['POST', `/recovery/${UUID}/approve`, [I]],
  ['POST', `/recovery/${UUID}/certificates/${ID}/tx`, [I]], ['POST', `/recovery/${UUID}/certificates/${ID}/failure`, [I]],
  ['POST', '/gdpr', [T]], ['GET', '/gdpr', [T, I, G]], ['GET', `/gdpr/${UUID}`, [T, I, G]], ['POST', `/gdpr/${UUID}/approve`, [I]],
  ['POST', `/gdpr/${UUID}/reject`, [I]], ['POST', `/gdpr/${UUID}/tx`, [I]], ['POST', `/gdpr/${UUID}/failure`, [I]],
];

test.each(ROTTE)('%s %s: solo %j', async (metodo, percorso, ammessi) => {
  const token = { [G]: await tokenGarante(), [I]: (await creaAteneo()).token, [T]: (await creaStudente()).token };
  await api(metodo, percorso, { atteso: 401, codice: 'NON_AUTENTICATO' });
  for (const ruolo of [G, I, T]) {
    if (!ammessi.includes(ruolo)) await api(metodo, percorso, { token: token[ruolo], atteso: 403, codice: 'RUOLO_NON_AUTORIZZATO' });
    else await expect(api(metodo, percorso, { token: token[ruolo], atteso: 403 })).rejects.toThrow(); // qualunque esito tranne 403
  }
});

test('/health indica quale servizio manca', async () => {
  expect(await api('GET', '/health')).toEqual({ stato: 'OK' });
  ambiente.chain.ultimoBlocco = async () => { throw new Error('spento'); };
  const { errore } = await api('GET', '/health', { atteso: 503, codice: 'SERVIZIO_NON_DISPONIBILE' });
  expect(errore.dettagli).toEqual([{ campo: 'blockchain', problema: 'non raggiungibile' }]);
});
