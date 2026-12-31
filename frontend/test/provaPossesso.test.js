// UC-10: la blockchain è sostituita da una funzione finta, le firme sono vere.
import { HDNodeWallet } from 'ethers';
import { beforeEach, expect, test, vi } from 'vitest';
import { CHAIN_ID, EIP712, deployment } from '../src/config.js';
import { leggiProprietario } from '../src/services/letturaChain.js';
import { verificaProva } from '../src/services/provaPossesso.js';

vi.mock('../src/services/letturaChain.js', () => ({ leggiProprietario: vi.fn() }));

const titolare = HDNodeWallet.createRandom();
const estraneo = HDNodeWallet.createRandom();
const ID = `0x${'11'.repeat(32)}`;
const NONCE = '00112233445566778899aabbccddeeff';
const tra = (secondi) => Math.floor(Date.now() / 1000) + secondi;

async function prova({ firmatario = titolare, dominio = {}, ...campi } = {}) {
  const payload = { certificateId: ID, nonce: NONCE, scadenza: tra(300), ...campi };
  const { domain, types } = EIP712.provaPossesso;
  const completo = { ...domain, chainId: CHAIN_ID, verifyingContract: deployment.CertiChain, ...dominio };
  return { payload, firmaEIP712: await firmatario.signTypedData(completo, types, payload) };
}
const verifica = (dati, nonceAtteso = NONCE) => verificaProva({ testo: JSON.stringify(dati), certificateId: ID, nonceAtteso });

beforeEach(() => {
  vi.mocked(leggiProprietario).mockReset().mockResolvedValue(titolare.address);
});

test('accetta la prova del titolare', async () => {
  expect(await verifica(await prova())).toMatchObject({ valida: true, debole: false });
});

test('segnala come debole la prova senza sfida del verificatore', async () => {
  expect(await verifica(await prova(), null)).toMatchObject({ valida: true, debole: true });
});

test.each([
  ['altro wallet', () => prova({ firmatario: estraneo })],
  ['altro certificato', () => prova({ certificateId: `0x${'22'.repeat(32)}` })],
  ['altra sfida', () => prova({ nonce: 'ff'.repeat(16) })],
  ['scaduta', () => prova({ scadenza: tra(-1) })],
  ['scadenza troppo lontana', () => prova({ scadenza: tra(3600) })],
  ['firmata per un altro contratto', () => prova({ dominio: { verifyingContract: deployment.MultiSigGovernance } })],
  ['firmata per un’altra rete', () => prova({ dominio: { chainId: 1 } })],
  ['scadenza modificata dopo la firma', async () => {
    const buona = await prova();
    return { ...buona, payload: { ...buona.payload, scadenza: buona.payload.scadenza - 1 } };
  }],
  ['testo a caso', async () => ({ ciao: 1 })],
])('rifiuta: %s', async (_, crea) => {
  expect(await verifica(await crea())).toMatchObject({ valida: false });
});

test('rifiuta se il certificato è stato cancellato', async () => {
  vi.mocked(leggiProprietario).mockResolvedValue(null);
  expect(await verifica(await prova())).toMatchObject({ valida: false });
});

test('se la blockchain non risponde dà errore, non "prova non valida"', async () => {
  vi.mocked(leggiProprietario).mockRejectedValue(new Error('rete'));
  await expect(verifica(await prova())).rejects.toThrow();
});
