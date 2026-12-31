// Configurazione PUBBLICA del Frontend: variabili VITE_* (§6.7) e file di /shared.
// Gli indirizzi dei contratti non si scrivono mai a mano: arrivano da shared/deployments/<chainId>.json.
import abiCertiChain from '../../shared/abi/CertiChain.json';
import eip712 from '../../shared/eip712.json';

const deployments = import.meta.glob('../../shared/deployments/*.json', { eager: true, import: 'default' });

export const CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID);
export const RPC_URLS = import.meta.env.VITE_RPC_URLS.split(',').map((url) => url.trim()).filter(Boolean);
export const API_URL = import.meta.env.VITE_API_URL.replace(/\/$/, '');
export const SPID_URL = import.meta.env.VITE_SPID_URL.replace(/\/$/, '');
export const MAX_PDF_MB = 10;

export const deployment = deployments[`../../shared/deployments/${CHAIN_ID}.json`];
if (!deployment) throw new Error(`Manca shared/deployments/${CHAIN_ID}.json: eseguire prima il deploy dei contratti.`);

export const ABI = abiCertiChain;
export const EIP712 = eip712;

const RETI = {
  31337: { nome: 'CertiChain locale (Hardhat)', valuta: 'ETH' },
  11155111: { nome: 'Sepolia', valuta: 'ETH', esploratore: 'https://sepolia.etherscan.io' },
  42161: { nome: 'Arbitrum One', valuta: 'ETH', esploratore: 'https://arbiscan.io' },
};
export const RETE = RETI[CHAIN_ID];
