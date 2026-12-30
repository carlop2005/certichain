// SOLO SVILUPPO: firma un messaggio al posto di MetaMask con un account di prova Hardhat (§2.2).
// Uso: node scripts/firma-prova.js <numero account> "<messaggio>"
import { HDNodeWallet } from 'ethers';

// Frase pubblica e uguale per tutti di Hardhat: mai usarla su Sepolia o Arbitrum One.
const FRASE_HARDHAT = 'test test test test test test test test test test test junk';

/** Account di prova di §2.2: 0 = deployer, 1 = relayer, 2-4 = Garanti, 5-6 = atenei, 7-9 = studenti. */
export const walletHardhat = (numero) => HDNodeWallet.fromPhrase(FRASE_HARDHAT, undefined, `m/44'/60'/0'/0/${numero}`);

if (import.meta.main) {
  const [numero, messaggio] = process.argv.slice(2);
  if (!/^\d+$/.test(numero ?? '') || !messaggio) {
    console.error('Uso: node scripts/firma-prova.js <numero account> "<messaggio>"');
    process.exit(1);
  }
  console.log(await walletHardhat(numero).signMessage(messaggio));
}
