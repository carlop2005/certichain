const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const SHARED_DIR = path.resolve(ROOT_DIR, "..", "shared");
const ABI_DIR = path.join(SHARED_DIR, "abi");
const DEPLOYMENTS_DIR = path.join(SHARED_DIR, "deployments");

const CONTRATTI = [
  { nome: "CertiChain", percorso: "contracts/CertiChain.sol/CertiChain.json" },
  {
    nome: "MultiSigGovernance",
    percorso: "contracts/MultiSigGovernance.sol/MultiSigGovernance.json",
  },
];

/**
 * Esporta le sole ABI pure in /shared/abi e, se forniti, i dati di deploy in
 * /shared/deployments/<chainId>.json.
 */
function esportaShared(deployment) {
  fs.mkdirSync(ABI_DIR, { recursive: true });

  for (const contratto of CONTRATTI) {
    const artifactPath = path.join(ROOT_DIR, "artifacts", contratto.percorso);
    if (!fs.existsSync(artifactPath)) {
      throw new Error(
        `Artifact mancante: ${artifactPath}. Esegui prima "npx hardhat compile".`
      );
    }

    const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
    const outPath = path.join(ABI_DIR, `${contratto.nome}.json`);
    fs.writeFileSync(outPath, `${JSON.stringify(artifact.abi, null, 2)}\n`, "utf8");
    console.log(`ABI esportata: ${outPath}`);
  }

  if (deployment) {
    fs.mkdirSync(DEPLOYMENTS_DIR, { recursive: true });
    const deployPath = path.join(DEPLOYMENTS_DIR, `${deployment.chainId}.json`);
    const contenuto = {
      chainId: Number(deployment.chainId),
      MultiSigGovernance: deployment.MultiSigGovernance,
      CertiChain: deployment.CertiChain,
      deployBlock: Number(deployment.deployBlock),
    };
    fs.writeFileSync(deployPath, `${JSON.stringify(contenuto, null, 2)}\n`, "utf8");
    console.log(`Deployment esportato: ${deployPath}`);
  }
}

if (require.main === module) {
  esportaShared();
}

module.exports = { esportaShared };