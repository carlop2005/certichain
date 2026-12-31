// Vettori vincolanti di §6.3, uguali per tutti i moduli: se uno fallisce, le firme o le impronte non coincidono più.
import { TypedDataEncoder } from 'ethers';
import { expect, test } from 'vitest';
import vettori from '../../shared/vettori-test.json';
import { EIP712 } from '../src/config.js';
import { calcolaSaltedHash } from '../src/services/cripto.js';
import { datiVoto } from '../src/services/governance.js';

test('Salted Hash', async () => {
  const { pdfAscii, salt, atteso } = vettori.saltedHash;
  expect(await calcolaSaltedHash(new TextEncoder().encode(pdfAscii), salt)).toBe(atteso);
});

test('Hash EIP-712 di ProvaPossesso', () => {
  const { chainId, verifyingContract, message, atteso } = vettori.provaPossesso;
  const { domain, types } = EIP712.provaPossesso;
  expect(TypedDataEncoder.hash({ ...domain, chainId, verifyingContract }, types, message)).toBe(atteso);
});

test('Hash EIP-712 di PropostaAccreditamento, partendo dai dati delle API', () => {
  const { message, atteso } = vettori.propostaAccreditamento;
  const { dominio, tipi, messaggio } = datiVoto(
    {
      propostaId: message.propostaId,
      tipoAzione: message.tipoAzione,
      ente: { walletAddress: message.ente.toLowerCase(), denominazioneUfficiale: message.denominazioneUfficiale },
      scadenzaFirma: message.scadenza,
    },
    message.favorevole
  );
  expect(TypedDataEncoder.hash(dominio, tipi, messaggio)).toBe(atteso);
});
