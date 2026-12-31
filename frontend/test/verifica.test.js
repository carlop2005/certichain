import { describe, expect, test } from 'vitest';
import { leggiLink } from '../src/services/linkVerifica.js';
import { valutaEsito } from '../src/services/verifica.js';

const HASH = `0x${'ab'.repeat(32)}`;
const ALTRO = `0x${'cd'.repeat(32)}`;
const certificato = (campi = {}) => ({ saltedHash: HASH, stato: 1, emesso: 1000, compromissione: 0, ...campi });

describe('esito della verifica (§6.6)', () => {
  test.each([
    ['certificato mai esistito', null, HASH, 'INESISTENTE'],
    ['cancellato, anche se il PDF non corrisponde', certificato({ stato: 3 }), ALTRO, 'NON_VERIFICABILE'],
    ['PDF modificato di un certificato valido', certificato(), ALTRO, 'ALTERATO'],
    ['PDF modificato di un certificato revocato', certificato({ stato: 2 }), ALTRO, 'ALTERATO'],
    ['revocato', certificato({ stato: 2 }), HASH, 'REVOCATO'],
    ['emesso dopo il furto delle chiavi', certificato({ compromissione: 999 }), HASH, 'COMPROMESSO'],
    ['emesso nello stesso secondo del furto', certificato({ compromissione: 1000 }), HASH, 'VALIDO'],
    ['valido con PDF', certificato(), HASH, 'VALIDO'],
    ['valido con il solo QR', certificato(), null, 'VALIDO'],
  ])('%s', (_, dati, hash, atteso) => expect(valutaEsito(dati, hash)).toBe(atteso));
});

describe('link del QR (§6.2)', () => {
  test('legge id e Salt, qualunque sia il sito', () => {
    expect(leggiLink(`https://altro.example/x#id=${HASH}&s=${ALTRO}`)).toEqual({ id: HASH, salt: ALTRO });
  });
  test.each([undefined, '', 'https://example.org', '#id=0x12', `#s=${ALTRO}`])('rifiuta %s', (link) => {
    expect(leggiLink(link)).toBeNull();
  });
  test('senza Salt valido resta la sola lettura dello stato', () => {
    expect(leggiLink(`#id=${HASH}&s=sbagliato`)).toEqual({ id: HASH, salt: '' });
  });
});
