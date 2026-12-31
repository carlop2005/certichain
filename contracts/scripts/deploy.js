const hre = require("hardhat");
const { esportaShared } = require("./export-shared");

// Garanti di prova standard Hardhat (account 2, 3, 4 di §2.2).
// Usati SOLO come fallback su chainId 31337, mai su reti pubbliche.
const GARANTI_LOCALE = [
  "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
];
const SOGLIA_LOCALE = 2;

function leggiConfigurazione(chainId) {
  const rawGaranti = process.env.GARANTI_ADDRESSES;
  const rawSoglia = process.env.SOGLIA_QUORUM;

  if (chainId === 31337n) {
    const garanti = rawGaranti
      ? rawGaranti.split(",").map((addr) => addr.trim()).filter(Boolean)
      : GARANTI_LOCALE;
    const soglia = rawSoglia ? Number(rawSoglia) : SOGLIA_LOCALE;
    return { garanti, soglia };
  }

  if (!rawGaranti || !rawSoglia) {
    throw new Error(
      `Su chainId ${chainId} devi impostare esplicitamente GARANTI_ADDRESSES e SOGLIA_QUORUM nel .env.`
    );
  }

  return {
    garanti: rawGaranti.split(",").map((addr) => addr.trim()).filter(Boolean),
    soglia: Number(rawSoglia),
  };
}

/**
 * Sulla rete locale "docker compose up" riavvia questo script ogni volta che lo si lancia.
 * Un secondo deploy creerebbe contratti nuovi a indirizzi diversi, che Backend e Frontend già costruiti
 * non conoscono: se quelli del primo deploy ci sono, si tengono.
 */
async function contrattiGiaPresenti(deployer) {
  const MultiSigGovernance = hre.ethers.getCreateAddress({ from: deployer.address, nonce: 0 });
  const CertiChain = hre.ethers.getCreateAddress({ from: deployer.address, nonce: 1 });
  if ((await hre.ethers.provider.getCode(CertiChain)) === "0x") return null;
  const multiSig = await hre.ethers.getContractAt("MultiSigGovernance", MultiSigGovernance);
  if ((await multiSig.certiChain()) !== CertiChain) return null;
  return { MultiSigGovernance, CertiChain, deployBlock: 1 }; // blocco 1: è la prima transazione della rete locale
}

async function main() {
  const network = await hre.ethers.provider.getNetwork();
  const chainId = network.chainId;
  const [deployer] = await hre.ethers.getSigners();
  const { garanti, soglia } = leggiConfigurazione(chainId);

  console.log(`Deploy su chainId ${chainId} con deployer: ${deployer.address}`);

  const presenti = chainId === 31337n ? await contrattiGiaPresenti(deployer) : null;
  if (presenti) {
    console.log(`Contratti già presenti, nessun nuovo deploy: ${presenti.MultiSigGovernance}, ${presenti.CertiChain}`);
    esportaShared({ chainId, ...presenti });
    return;
  }

  console.log(`Garanti (${garanti.length}):`, garanti.join(", "));
  console.log(`Soglia quorum: ${soglia}`);

  // 1. Deploy MultiSigGovernance
  const MultiSigGovernance = await hre.ethers.getContractFactory("MultiSigGovernance");
  const multiSig = await MultiSigGovernance.deploy(garanti, soglia);
  const deployTx = multiSig.deploymentTransaction();
  const multiSigReceipt = await deployTx.wait();
  const multiSigAddress = await multiSig.getAddress();
  console.log(`MultiSigGovernance deployato a: ${multiSigAddress} (blocco ${multiSigReceipt.blockNumber})`);

  // 2. Deploy CertiChain passando l'indirizzo di MultiSigGovernance
  const CertiChain = await hre.ethers.getContractFactory("CertiChain");
  const certiChain = await CertiChain.deploy(multiSigAddress);
  await certiChain.waitForDeployment();
  const certiChainAddress = await certiChain.getAddress();
  console.log(`CertiChain deployato a: ${certiChainAddress}`);

  // 3. Collegamento one-shot MultiSig -> CertiChain
  const linkTx = await multiSig.setCertiChain(certiChainAddress);
  await linkTx.wait();
  console.log("Collegamento multiSig.setCertiChain completato.");

  // 4. Esportazione ABI e indirizzi in /shared
  esportaShared({
    chainId,
    MultiSigGovernance: multiSigAddress,
    CertiChain: certiChainAddress,
    deployBlock: multiSigReceipt.blockNumber,
  });
}

main().catch((errore) => {
  console.error("Errore durante il deploy:", errore);
  process.exitCode = 1;
});