// Crea .env e docker/secrets con valori casuali (ARCHITETTURA.md §6.7).
// Uso, dalla radice del repository: node scripts/genera-segreti.mjs
// Non sovrascrive mai un file che esiste già: rigenerare una chiave
// renderebbe illeggibili i dati cifrati con quella vecchia.
import { randomBytes, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const radice = join(dirname(fileURLToPath(import.meta.url)), '..');
const cartellaSegreti = join(radice, 'docker', 'secrets');
const casuale = () => randomBytes(32).toString('hex');

// Chiavi PUBBLICHE e note a tutti degli account Hardhat 0 e 1:
// valgono solo sulla rete locale, mai su Sepolia o Arbitrum One.
const chiaviHardhat = {
  DEPLOYER_PRIVATE_KEY: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  RELAYER_PRIVATE_KEY: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
};
// Si ottiene dal sito di Etherscan: un valore casuale non servirebbe
const daCompilareAMano = ['ETHERSCAN_API_KEY'];

function scriviSeManca(percorso, contenuto, mode) {
  if (existsSync(percorso)) {
    console.log(`Già presente, non modificato: ${percorso}`);
    return;
  }
  writeFileSync(percorso, contenuto, { mode });
  console.log(`Creato: ${percorso}`);
}

function creaEnv() {
  const valori = {};
  return readFileSync(join(radice, '.env.example'), 'utf8')
    .split(/\r?\n/)
    .map((riga) => {
      const vuota = riga.match(/^([A-Z0-9_]+)=$/);
      if (vuota) {
        const nome = vuota[1];
        const segreto = /_(KEY|SECRET|PASSWORD|PASSPHRASE|TOKEN)$/.test(nome);
        if (!segreto || daCompilareAMano.includes(nome)) return riga;
        valori[nome] = chiaviHardhat[nome] ?? casuale();
        return `${nome}=${valori[nome]}`;
      }
      // DATABASE_URL contiene la stessa password di POSTGRES_PASSWORD
      if (riga.startsWith('DATABASE_URL=')) {
        return riga.replace(':PASSWORD@', `:${valori.POSTGRES_PASSWORD}@`);
      }
      return riga;
    })
    .join('\n');
}

// La cartella è chiusa agli altri utenti del PC; i file dentro restano leggibili
// perché i container li aprono con un utente diverso dal proprietario.
mkdirSync(cartellaSegreti, { recursive: true, mode: 0o700 });
scriviSeManca(join(radice, '.env'), creaEnv(), 0o600);
scriviSeManca(join(cartellaSegreti, 'swarm.key'), `/key/swarm/psk/1.0.0/\n/base16/\n${casuale()}\n`, 0o644);

// Coppia ES256 dello SPID simulato: vanno create sempre insieme
const privata = join(cartellaSegreti, 'spid_private.pem');
const pubblica = join(cartellaSegreti, 'spid_public.pem');
if (existsSync(privata) !== existsSync(pubblica)) {
  console.error('ERRORE: in docker/secrets c\'è una sola delle due chiavi SPID. Eliminala e rilancia lo script.');
  process.exit(1);
}
const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
scriviSeManca(privata, privateKey, 0o644);
scriviSeManca(pubblica, publicKey, 0o644);
