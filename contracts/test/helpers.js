const { ethers } = require("hardhat");

const CHAIN_ID_LOCALE = 31337n;

const StatoCertificato = {
  PRELIMINARE: 0n,
  VALID: 1n,
  REVOKED: 2n,
  BURNED_GDPR: 3n,
};

const TIPI_GOVERNANCE = {
  ACCREDITAMENTO: {
    PropostaAccreditamento: [
      { name: "propostaId", type: "bytes32" },
      { name: "tipoAzione", type: "string" },
      { name: "ente", type: "address" },
      { name: "denominazioneUfficiale", type: "string" },
      { name: "scadenza", type: "uint256" },
      { name: "favorevole", type: "bool" },
    ],
  },
  REVOCA_ENTE: {
    PropostaRevocaEnte: [
      { name: "propostaId", type: "bytes32" },
      { name: "tipoAzione", type: "string" },
      { name: "ente", type: "address" },
      { name: "dataCompromissione", type: "uint256" },
      { name: "scadenza", type: "uint256" },
      { name: "favorevole", type: "bool" },
    ],
  },
  RIEMISSIONE_SBT: {
    PropostaRiemissioneSBT: [
      { name: "propostaId", type: "bytes32" },
      { name: "tipoAzione", type: "string" },
      { name: "certificateId", type: "bytes32" },
      { name: "nuovoWallet", type: "address" },
      { name: "scadenza", type: "uint256" },
      { name: "favorevole", type: "bool" },
    ],
  },
  CANCELLAZIONE_GDPR: {
    PropostaCancellazioneGDPR: [
      { name: "propostaId", type: "bytes32" },
      { name: "tipoAzione", type: "string" },
      { name: "certificateIds", type: "bytes32[]" },
      { name: "scadenza", type: "uint256" },
      { name: "favorevole", type: "bool" },
    ],
  },
};

function dominioGovernance(chainId, verifyingContract) {
  return {
    name: "CertiChain Governance",
    version: "1",
    chainId,
    verifyingContract,
  };
}

function ordinaSigners(signers) {
  return [...signers].sort((a, b) => {
    const addrA = BigInt(a.address);
    const addrB = BigInt(b.address);
    if (addrA < addrB) return -1;
    if (addrA > addrB) return 1;
    return 0;
  });
}

async function firmaOrdinata(signers, domain, types, message) {
  const ordinati = ordinaSigners(signers);
  return Promise.all(
    ordinati.map((signer) => signer.signTypedData(domain, types, message))
  );
}

/**
 * Fixture isolata per testare CertiChain.sol con un signer fittizio come Multi-Sig.
 */
async function deployCertiChainIsolatoFixture() {
  const [deployer, mockMultiSig, ateneoA, ateneoB, studente1, studente2, nuovoWallet, estraneo] =
    await ethers.getSigners();

  const CertiChain = await ethers.getContractFactory("CertiChain");
  const certiChain = await CertiChain.deploy(mockMultiSig.address);
  await certiChain.waitForDeployment();

  const ISSUER_ROLE = await certiChain.ISSUER_ROLE();
  const DEFAULT_ADMIN_ROLE = await certiChain.DEFAULT_ADMIN_ROLE();

  return {
    certiChain,
    deployer,
    mockMultiSig,
    ateneoA,
    ateneoB,
    studente1,
    studente2,
    nuovoWallet,
    estraneo,
    ISSUER_ROLE,
    DEFAULT_ADMIN_ROLE,
  };
}

/**
 * Fixture integrata con MultiSigGovernance (n = 3, m = 2) e CertiChain collegati.
 */
async function deploySistemaCompletoFixture() {
  const [
    deployer,
    relayer,
    garante1,
    garante2,
    garante3,
    ateneoA,
    ateneoB,
    studente1,
    studente2,
    nuovoWallet,
    estraneo,
  ] = await ethers.getSigners();

  const garanti = [garante1.address, garante2.address, garante3.address];
  const MultiSigGovernance = await ethers.getContractFactory("MultiSigGovernance");
  const multiSig = await MultiSigGovernance.deploy(garanti, 2);
  await multiSig.waitForDeployment();

  const multiSigAddress = await multiSig.getAddress();
  const CertiChain = await ethers.getContractFactory("CertiChain");
  const certiChain = await CertiChain.deploy(multiSigAddress);
  await certiChain.waitForDeployment();

  const certiChainAddress = await certiChain.getAddress();
  await (await multiSig.setCertiChain(certiChainAddress)).wait();

  const domain = dominioGovernance(CHAIN_ID_LOCALE, multiSigAddress);

  return {
    multiSig,
    certiChain,
    domain,
    deployer,
    relayer,
    garante1,
    garante2,
    garante3,
    ateneoA,
    ateneoB,
    studente1,
    studente2,
    nuovoWallet,
    estraneo,
    ISSUER_ROLE: await certiChain.ISSUER_ROLE(),
  };
}

module.exports = {
  StatoCertificato,
  TIPI_GOVERNANCE,
  dominioGovernance,
  ordinaSigners,
  firmaOrdinata,
  deployCertiChainIsolatoFixture,
  deploySistemaCompletoFixture,
};