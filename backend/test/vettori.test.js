// Vettori vincolanti di §6.3, uguali per tutti i moduli.
import { TypedDataEncoder } from 'ethers';
import { expect, test } from 'vitest';
import vettori from '../../shared/vettori-test.json' with { type: 'json' };
import { calcolaSaltedHash } from '../src/services/pdfService.js';
import { datiGovernance } from '../src/utils/eip712.js';

test('Salted Hash', () => {
  const { pdfAscii, salt, atteso } = vettori.saltedHash;
  expect(calcolaSaltedHash(Buffer.from(pdfAscii), salt)).toBe(atteso);
});

test('Hash EIP-712 di PropostaAccreditamento', () => {
  const { message, atteso } = vettori.propostaAccreditamento;
  const { dominio, tipi, messaggio } = datiGovernance(
    {
      propostaId: message.propostaId,
      tipoAzione: message.tipoAzione,
      walletEnte: message.ente.toLowerCase(), // nel database gli indirizzi sono in minuscolo
      denominazioneUfficiale: message.denominazioneUfficiale,
      scadenzaFirma: message.scadenza,
    },
    message.favorevole
  );
  expect(TypedDataEncoder.hash(dominio, tipi, messaggio)).toBe(atteso);
});
