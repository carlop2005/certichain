const fs = require("fs");
const path = require("path");
const { expect } = require("chai");
const { ethers } = require("hardhat");

// Carica shared/eip712.json definito esattamente in §4.5 di ARCHITETTURA.md.
const eip712Path = path.resolve(__dirname, "..", "..", "shared", "eip712.json");
const eip712 = JSON.parse(fs.readFileSync(eip712Path, "utf8"));

// Vettori vincolanti di §6.3 di ARCHITETTURA.md.
// NOTA: quando le chiavi JSON di shared/vettori-test.json saranno fissate dal modulo Infrastruttura,
// sostituire queste costanti con require("../../shared/vettori-test.json").
const VETTORI = {
  saltedHash: {
    pdfAscii: "%PDF-1.7 CertiChain",
    salt: "0x000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    atteso: "0xb7b4dc652ba9dd8a0fd276ef113d505de8ae6b136884e5712935062d12d86b23",
  },
  provaPossesso: {
    chainId: 31337,
    verifyingContract: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
    message: {
      certificateId: `0x${"11".repeat(32)}`,
      nonce: "00112233445566778899aabbccddeeff",
      scadenza: 1800000000,
    },
    atteso: "0xa8e689bf6a118d6eed755ef80a539581eaa87e8a2ab45c9fdcb1fdb110fc3c26",
  },
  propostaAccreditamento: {
    chainId: 31337,
    verifyingContract: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
    message: {
      propostaId: `0x${"22".repeat(32)}`,
      tipoAzione: "ACCREDITAMENTO",
      ente: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      denominazioneUfficiale: "Università degli Studi di Salerno",
      scadenza: 1800000000,
      favorevole: true,
    },
    atteso: "0xbe43ab7ac28ae27401f6ce74a1626f4ac635ac51a6a9faff93f35d43f08d38c1",
  },
};

describe("Vettori di test (§6.3) e coerenza shared/eip712.json", function () {
  it("calcola il Salted Hash esatto concatenando PDF e 32 byte grezzi del Salt", function () {
    const pdfBytes = Buffer.from(VETTORI.saltedHash.pdfAscii, "ascii");
    const saltBytes = ethers.getBytes(VETTORI.saltedHash.salt);
    const calcolato = ethers.sha256(ethers.concat([pdfBytes, saltBytes]));

    expect(calcolato).to.equal(VETTORI.saltedHash.atteso);
  });

  it("calcola l'hash EIP-712 esatto di ProvaPossesso", function () {
    const domain = {
      ...eip712.provaPossesso.domain,
      chainId: VETTORI.provaPossesso.chainId,
      verifyingContract: VETTORI.provaPossesso.verifyingContract,
    };
    const calcolato = ethers.TypedDataEncoder.hash(
      domain,
      eip712.provaPossesso.types,
      VETTORI.provaPossesso.message
    );

    expect(calcolato).to.equal(VETTORI.provaPossesso.atteso);
  });

  it("calcola l'hash EIP-712 esatto di PropostaAccreditamento", function () {
    const domain = {
      ...eip712.governance.domain,
      chainId: VETTORI.propostaAccreditamento.chainId,
      verifyingContract: VETTORI.propostaAccreditamento.verifyingContract,
    };
    const calcolato = ethers.TypedDataEncoder.hash(
      domain,
      eip712.governance.types.ACCREDITAMENTO,
      VETTORI.propostaAccreditamento.message
    );

    expect(calcolato).to.equal(VETTORI.propostaAccreditamento.atteso);
  });

  it("verifica la firma EIP-712 on-chain di PropostaAccreditamento col dominio di shared/eip712.json", async function () {
    const [, , garante1, garante2, garante3] = await ethers.getSigners();
    const MultiSig = await ethers.getContractFactory("MultiSigGovernance");
    const multiSig = await MultiSig.deploy(
      [garante1.address, garante2.address, garante3.address],
      2
    );
    await multiSig.waitForDeployment();

    const domain = {
      ...eip712.governance.domain,
      chainId: 31337,
      verifyingContract: await multiSig.getAddress(),
    };

    expect(await multiSig.domainSeparator()).to.equal(
      ethers.TypedDataEncoder.hashDomain(domain)
    );
  });
});