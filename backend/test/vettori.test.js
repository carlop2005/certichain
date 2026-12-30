// Vettori vincolanti di §6.3.
import { TypedDataEncoder } from 'ethers';
import { expect, test } from 'vitest';
import { calcolaSaltedHash } from '../src/services/pdfService.js';
import { datiGovernance } from '../src/utils/eip712.js';

test('Salted Hash', () => {
  const salt = '0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
  expect(calcolaSaltedHash(Buffer.from('%PDF-1.7 CertiChain'), salt)).toBe(
    '0xb7b4dc652ba9dd8a0fd276ef113d505de8ae6b136884e5712935062d12d86b23'
  );
});

test('Hash EIP-712 di PropostaAccreditamento', () => {
  const { dominio, tipi, messaggio } = datiGovernance(
    {
      propostaId: `0x${'22'.repeat(32)}`,
      tipoAzione: 'ACCREDITAMENTO',
      walletEnte: '0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc',
      denominazioneUfficiale: 'Università degli Studi di Salerno',
      scadenzaFirma: 1800000000,
    },
    true
  );
  expect(TypedDataEncoder.hash(dominio, tipi, messaggio)).toBe('0xbe43ab7ac28ae27401f6ce74a1626f4ac635ac51a6a9faff93f35d43f08d38c1');
});
