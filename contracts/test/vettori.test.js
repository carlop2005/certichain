const fs = require("fs");
const path = require("path");
const { expect } = require("chai");
const { ethers } = require("hardhat");

// Carica shared/eip712.json definito esattamente in §4.5 di ARCHITETTURA.md.
const eip712Path = path.resolve(__dirname, "..", "..", "shared", "eip712.json");
const eip712 = JSON.parse(fs.readFileSync(eip712Path, "utf8"));

// Vettori vincolanti di §6.3, uguali per tutti i moduli.
const VETTORI = require("../../shared/vettori-test.json");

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
