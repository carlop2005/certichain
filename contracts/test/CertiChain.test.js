const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  loadFixture,
  time,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const {
  StatoCertificato,
  deployCertiChainIsolatoFixture,
} = require("./helpers");

describe("CertiChain", function () {
  const CERT_ID_1 = ethers.id("cert-1");
  const CERT_ID_2 = ethers.id("cert-2");
  const HASH_1 = ethers.sha256(ethers.toUtf8Bytes("pdf-1+salt-1"));
  const HASH_2 = ethers.sha256(ethers.toUtf8Bytes("pdf-2+salt-2"));
  const NOME_ATENEO_A = "Università degli Studi di Salerno";
  const NOME_ATENEO_B = "Politecnico di Test";

  async function accredita(certiChain, mockMultiSig, issuerRole, ateneo, nome) {
    await certiChain
      .connect(mockMultiSig)
      ["grantRole(bytes32,address,string)"](issuerRole, ateneo.address, nome);
  }

  async function emetti(certiChain, issuer, student, certId, saltedHash) {
    const deadline = (await time.latest()) + 1200;
    const tx = await certiChain
      .connect(issuer)
      .mintSBT(student.address, certId, saltedHash, deadline);
    const receipt = await tx.wait();
    const block = await ethers.provider.getBlock(receipt.blockNumber);
    return { tx, timestamp: BigInt(block.timestamp), deadline };
  }

  describe("Costruttore e configurazione iniziale", function () {
    it("rifiuta indirizzo multiSig zero", async function () {
      const CertiChain = await ethers.getContractFactory("CertiChain");
      await expect(CertiChain.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        CertiChain,
        "IndirizzoNonValido"
      );
    });

    it("imposta nome, simbolo, DEFAULT_ADMIN_ROLE e costanti", async function () {
      const { certiChain, mockMultiSig, DEFAULT_ADMIN_ROLE, deployer } =
        await loadFixture(deployCertiChainIsolatoFixture);

      expect(await certiChain.name()).to.equal("CertiChain Certificate");
      expect(await certiChain.symbol()).to.equal("CERT");
      expect(await certiChain.MAX_BATCH_GDPR()).to.equal(50n);
      expect(await certiChain.hasRole(DEFAULT_ADMIN_ROLE, mockMultiSig.address)).to.equal(true);
      expect(await certiChain.hasRole(DEFAULT_ADMIN_ROLE, deployer.address)).to.equal(false);
      expect(await certiChain.supportsInterface("0x80ac58cd")).to.equal(true); // ERC721
      expect(await certiChain.supportsInterface("0x7965db0b")).to.equal(true); // AccessControl
      expect(await certiChain.supportsInterface("0xffffffff")).to.equal(false);
    });
  });

  describe("Gestione ruoli e blocco versioni a 2 parametri (D-04)", function () {
    it("disabilita sempre grantRole, revokeRole e renounceRole a 2 parametri", async function () {
      const { certiChain, mockMultiSig, ateneoA, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["grantRole(bytes32,address)"](ISSUER_ROLE, ateneoA.address)
      ).to.be.revertedWithCustomError(certiChain, "GestioneRuoliDisabilitata");

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["revokeRole(bytes32,address)"](ISSUER_ROLE, ateneoA.address)
      ).to.be.revertedWithCustomError(certiChain, "GestioneRuoliDisabilitata");

      await expect(
        certiChain.connect(ateneoA).renounceRole(ISSUER_ROLE, ateneoA.address)
      ).to.be.revertedWithCustomError(certiChain, "GestioneRuoliDisabilitata");
    });

    it("applica tutti i controlli su grantRole a 3 parametri", async function () {
      const { certiChain, mockMultiSig, ateneoA, estraneo, ISSUER_ROLE, DEFAULT_ADMIN_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);

      await expect(
        certiChain
          .connect(estraneo)
          ["grantRole(bytes32,address,string)"](ISSUER_ROLE, ateneoA.address, NOME_ATENEO_A)
      )
        .to.be.revertedWithCustomError(certiChain, "AccessControlUnauthorizedAccount")
        .withArgs(estraneo.address, DEFAULT_ADMIN_ROLE);

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["grantRole(bytes32,address,string)"](
            DEFAULT_ADMIN_ROLE,
            ateneoA.address,
            NOME_ATENEO_A
          )
      ).to.be.revertedWithCustomError(certiChain, "GestioneRuoliDisabilitata");

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["grantRole(bytes32,address,string)"](
            ISSUER_ROLE,
            ethers.ZeroAddress,
            NOME_ATENEO_A
          )
      ).to.be.revertedWithCustomError(certiChain, "IndirizzoNonValido");

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["grantRole(bytes32,address,string)"](ISSUER_ROLE, ateneoA.address, "")
      ).to.be.revertedWithCustomError(certiChain, "DenominazioneVuota");

      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);
      const ente = await certiChain.getEnte(ateneoA.address);
      expect(ente.denominazioneUfficiale).to.equal(NOME_ATENEO_A);
      expect(ente.accreditato).to.equal(true);
      expect(ente.dataAccreditamento).to.be.gt(0n);
      expect(ente.dataRevoca).to.equal(0n);
      expect(ente.dataCompromissione).to.equal(0n);

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["grantRole(bytes32,address,string)"](ISSUER_ROLE, ateneoA.address, "Altro Nome")
      )
        .to.be.revertedWithCustomError(certiChain, "EnteGiaRegistrato")
        .withArgs(ateneoA.address);
    });

    it("applica tutti i controlli su revokeRole a 3 parametri e impedisce il rientro", async function () {
      const { certiChain, mockMultiSig, ateneoA, estraneo, ISSUER_ROLE, DEFAULT_ADMIN_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);

      await expect(
        certiChain
          .connect(estraneo)
          ["revokeRole(bytes32,address,uint64)"](ISSUER_ROLE, ateneoA.address, 0)
      )
        .to.be.revertedWithCustomError(certiChain, "AccessControlUnauthorizedAccount")
        .withArgs(estraneo.address, DEFAULT_ADMIN_ROLE);

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["revokeRole(bytes32,address,uint64)"](DEFAULT_ADMIN_ROLE, ateneoA.address, 0)
      ).to.be.revertedWithCustomError(certiChain, "GestioneRuoliDisabilitata");

      await expect(
        certiChain
          .connect(mockMultiSig)
          ["revokeRole(bytes32,address,uint64)"](ISSUER_ROLE, ateneoA.address, 0)
      )
        .to.be.revertedWithCustomError(certiChain, "EnteNonAccreditato")
        .withArgs(ateneoA.address);

      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);

      const futura = (await time.latest()) + 3600;
      await expect(
        certiChain
          .connect(mockMultiSig)
          ["revokeRole(bytes32,address,uint64)"](ISSUER_ROLE, ateneoA.address, futura)
      ).to.be.revertedWithCustomError(certiChain, "DataCompromissioneFutura");

      const dataCompromissione = (await time.latest()) - 100;
      await certiChain
        .connect(mockMultiSig)
        ["revokeRole(bytes32,address,uint64)"](
          ISSUER_ROLE,
          ateneoA.address,
          dataCompromissione
        );

      const ente = await certiChain.getEnte(ateneoA.address);
      expect(ente.accreditato).to.equal(false);
      expect(ente.dataRevoca).to.be.gt(0n);
      expect(ente.dataCompromissione).to.equal(BigInt(dataCompromissione));

      // Un wallet revocato non può rientrare
      await expect(
        certiChain
          .connect(mockMultiSig)
          ["grantRole(bytes32,address,string)"](ISSUER_ROLE, ateneoA.address, NOME_ATENEO_A)
      )
        .to.be.revertedWithCustomError(certiChain, "EnteGiaRegistrato")
        .withArgs(ateneoA.address);
    });
  });

  describe("mintSBT e letture gasless", function () {
    it("emette un SBT con tokenId crescente, tokenURI vuoto e letture coerenti", async function () {
      const { certiChain, mockMultiSig, ateneoA, studente1, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);

      const { tx, timestamp } = await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);

      await expect(tx)
        .to.emit(certiChain, "CertificateIssued")
        .withArgs(CERT_ID_1, ateneoA.address, studente1.address, 1n, HASH_1, timestamp);

      const data = await certiChain.getCertificateData(CERT_ID_1);
      expect(data.onChainHash).to.equal(HASH_1);
      expect(data.issuerAddress).to.equal(ateneoA.address);
      expect(data.issuerName).to.equal(NOME_ATENEO_A);
      expect(data.status).to.equal(StatoCertificato.VALID);
      expect(data.timestamp).to.equal(timestamp);
      expect(data.compromiseDate).to.equal(0n);

      expect(await certiChain.getCertificateOwner(CERT_ID_1)).to.equal(studente1.address);
      expect(await certiChain.ownerOf(1n)).to.equal(studente1.address);
      expect(await certiChain.getStato(CERT_ID_1)).to.equal(StatoCertificato.VALID);
      expect(await certiChain.getTokenId(CERT_ID_1)).to.equal(1n);
      expect(await certiChain.getCertificateId(1n)).to.equal(CERT_ID_1);
      expect(await certiChain.tokenURI(1n)).to.equal("");
    });

    it("gestisce correttamente le letture su certificato inesistente", async function () {
      const { certiChain } = await loadFixture(deployCertiChainIsolatoFixture);

      expect(await certiChain.getStato(CERT_ID_1)).to.equal(StatoCertificato.PRELIMINARE);
      expect(await certiChain.getTokenId(CERT_ID_1)).to.equal(0n);
      expect(await certiChain.getCertificateId(99n)).to.equal(ethers.ZeroHash);

      await expect(certiChain.getCertificateData(CERT_ID_1))
        .to.be.revertedWithCustomError(certiChain, "CertificatoInesistente")
        .withArgs(CERT_ID_1);
      await expect(certiChain.getCertificateOwner(CERT_ID_1))
        .to.be.revertedWithCustomError(certiChain, "CertificatoInesistente")
        .withArgs(CERT_ID_1);
    });

    it("applica tutti i controlli in mintSBT", async function () {
      const { certiChain, mockMultiSig, ateneoA, studente1, estraneo, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);

      const now = await time.latest();
      await expect(
        certiChain.connect(estraneo).mintSBT(studente1.address, CERT_ID_1, HASH_1, now + 60)
      )
        .to.be.revertedWithCustomError(certiChain, "AccessControlUnauthorizedAccount")
        .withArgs(estraneo.address, ISSUER_ROLE);

      await expect(
        certiChain.connect(ateneoA).mintSBT(studente1.address, CERT_ID_1, HASH_1, now - 1)
      )
        .to.be.revertedWithCustomError(certiChain, "DeadlineSuperata")
        .withArgs(now - 1);

      await expect(
        certiChain
          .connect(ateneoA)
          .mintSBT(studente1.address, ethers.ZeroHash, HASH_1, now + 60)
      ).to.be.revertedWithCustomError(certiChain, "ParametroVuoto");

      await expect(
        certiChain
          .connect(ateneoA)
          .mintSBT(studente1.address, CERT_ID_1, ethers.ZeroHash, now + 60)
      ).to.be.revertedWithCustomError(certiChain, "ParametroVuoto");

      await expect(
        certiChain
          .connect(ateneoA)
          .mintSBT(ethers.ZeroAddress, CERT_ID_1, HASH_1, now + 60)
      ).to.be.revertedWithCustomError(certiChain, "IndirizzoNonValido");

      await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);
      await expect(
        certiChain.connect(ateneoA).mintSBT(studente1.address, CERT_ID_1, HASH_2, now + 600)
      )
        .to.be.revertedWithCustomError(certiChain, "CertificatoGiaEsistente")
        .withArgs(CERT_ID_1);
    });
  });

  describe("Vincolo Soulbound", function () {
    it("blocca transferFrom, safeTransferFrom, approve e setApprovalForAll", async function () {
      const { certiChain, mockMultiSig, ateneoA, studente1, studente2, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);
      await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);

      await expect(
        certiChain.connect(studente1).approve(studente2.address, 1n)
      ).to.be.revertedWithCustomError(certiChain, "TrasferimentoVietato");

      await expect(
        certiChain.connect(studente1).setApprovalForAll(studente2.address, true)
      ).to.be.revertedWithCustomError(certiChain, "TrasferimentoVietato");

      await expect(
        certiChain.connect(studente1).transferFrom(studente1.address, studente2.address, 1n)
      ).to.be.revertedWithCustomError(certiChain, "TrasferimentoVietato");

      await expect(
        certiChain
          .connect(studente1)
          ["safeTransferFrom(address,address,uint256)"](
            studente1.address,
            studente2.address,
            1n
          )
      ).to.be.revertedWithCustomError(certiChain, "TrasferimentoVietato");

      await expect(
        certiChain
          .connect(studente1)
          ["safeTransferFrom(address,address,uint256,bytes)"](
            studente1.address,
            studente2.address,
            1n,
            "0x1234"
          )
      ).to.be.revertedWithCustomError(certiChain, "TrasferimentoVietato");
    });
  });

  describe("revoke", function () {
    it("revoca il certificato senza bruciare il token e rispetta tutti i vincoli", async function () {
      const { certiChain, mockMultiSig, ateneoA, ateneoB, studente1, estraneo, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoB, NOME_ATENEO_B);

      await expect(certiChain.connect(estraneo).revoke(CERT_ID_1))
        .to.be.revertedWithCustomError(certiChain, "AccessControlUnauthorizedAccount")
        .withArgs(estraneo.address, ISSUER_ROLE);

      await expect(certiChain.connect(ateneoA).revoke(CERT_ID_1))
        .to.be.revertedWithCustomError(certiChain, "CertificatoInesistente")
        .withArgs(CERT_ID_1);

      await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);

      await expect(certiChain.connect(ateneoB).revoke(CERT_ID_1))
        .to.be.revertedWithCustomError(certiChain, "NonEmittenteOriginale")
        .withArgs(CERT_ID_1, ateneoB.address);

      const tx = await certiChain.connect(ateneoA).revoke(CERT_ID_1);
      const receipt = await tx.wait();
      const block = await ethers.provider.getBlock(receipt.blockNumber);

      await expect(tx)
        .to.emit(certiChain, "CertificateRevoked")
        .withArgs(CERT_ID_1, ateneoA.address, BigInt(block.timestamp));

      expect(await certiChain.getStato(CERT_ID_1)).to.equal(StatoCertificato.REVOKED);
      expect(await certiChain.ownerOf(1n)).to.equal(studente1.address);

      // Revoca irreversibile
      await expect(certiChain.connect(ateneoA).revoke(CERT_ID_1))
        .to.be.revertedWithCustomError(certiChain, "StatoNonValido")
        .withArgs(CERT_ID_1, StatoCertificato.REVOKED);
    });
  });

  describe("burnAndReissueSBT", function () {
    it("riemette verso un nuovo wallet preservando hash e timestamp e bruciando il vecchio token", async function () {
      const {
        certiChain,
        mockMultiSig,
        ateneoA,
        ateneoB,
        studente1,
        nuovoWallet,
        ISSUER_ROLE,
      } = await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoB, NOME_ATENEO_B);

      await expect(certiChain.connect(ateneoA).burnAndReissueSBT(CERT_ID_1, nuovoWallet.address))
        .to.be.revertedWithCustomError(certiChain, "CertificatoInesistente")
        .withArgs(CERT_ID_1);

      const { timestamp } = await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);

      // Con emittente attivo, né altro ateneo né Multi-Sig possono riemettere
      await expect(certiChain.connect(ateneoB).burnAndReissueSBT(CERT_ID_1, nuovoWallet.address))
        .to.be.revertedWithCustomError(certiChain, "NonAutorizzato")
        .withArgs(CERT_ID_1, ateneoB.address);
      await expect(
        certiChain.connect(mockMultiSig).burnAndReissueSBT(CERT_ID_1, nuovoWallet.address)
      )
        .to.be.revertedWithCustomError(certiChain, "NonAutorizzato")
        .withArgs(CERT_ID_1, mockMultiSig.address);

      await expect(certiChain.connect(ateneoA).burnAndReissueSBT(CERT_ID_1, ethers.ZeroAddress))
        .to.be.revertedWithCustomError(certiChain, "IndirizzoNonValido");
      await expect(certiChain.connect(ateneoA).burnAndReissueSBT(CERT_ID_1, studente1.address))
        .to.be.revertedWithCustomError(certiChain, "IndirizzoNonValido");

      const tx = await certiChain
        .connect(ateneoA)
        .burnAndReissueSBT(CERT_ID_1, nuovoWallet.address);
      await expect(tx)
        .to.emit(certiChain, "SBTReissued")
        .withArgs(CERT_ID_1, nuovoWallet.address, 1n, 2n);

      await expect(certiChain.ownerOf(1n))
        .to.be.revertedWithCustomError(certiChain, "ERC721NonexistentToken")
        .withArgs(1n);
      expect(await certiChain.getCertificateId(1n)).to.equal(ethers.ZeroHash);
      expect(await certiChain.getCertificateId(2n)).to.equal(CERT_ID_1);
      expect(await certiChain.getTokenId(CERT_ID_1)).to.equal(2n);
      expect(await certiChain.getCertificateOwner(CERT_ID_1)).to.equal(nuovoWallet.address);

      const data = await certiChain.getCertificateData(CERT_ID_1);
      expect(data.onChainHash).to.equal(HASH_1);
      expect(data.timestamp).to.equal(timestamp);

      // Dopo la revoca del certificato la riemissione non è consentita
      await certiChain.connect(ateneoA).revoke(CERT_ID_1);
      await expect(certiChain.connect(ateneoA).burnAndReissueSBT(CERT_ID_1, studente1.address))
        .to.be.revertedWithCustomError(certiChain, "StatoNonValido")
        .withArgs(CERT_ID_1, StatoCertificato.REVOKED);
    });

    it("dopo la revoca dell'emittente consente la riemissione solo al Multi-Sig", async function () {
      const { certiChain, mockMultiSig, ateneoA, studente1, nuovoWallet, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);
      await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);

      await certiChain
        .connect(mockMultiSig)
        ["revokeRole(bytes32,address,uint64)"](ISSUER_ROLE, ateneoA.address, 0);

      await expect(certiChain.connect(ateneoA).burnAndReissueSBT(CERT_ID_1, nuovoWallet.address))
        .to.be.revertedWithCustomError(certiChain, "NonAutorizzato")
        .withArgs(CERT_ID_1, ateneoA.address);

      await expect(
        certiChain.connect(mockMultiSig).burnAndReissueSBT(CERT_ID_1, nuovoWallet.address)
      )
        .to.emit(certiChain, "SBTReissued")
        .withArgs(CERT_ID_1, nuovoWallet.address, 1n, 2n);
    });
  });

  describe("burnForGDPR", function () {
    it("verifica limiti batch (0 e 51), stati e atomicità", async function () {
      const { certiChain, mockMultiSig, ateneoA, ateneoB, studente1, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoB, NOME_ATENEO_B);

      await expect(certiChain.connect(ateneoA).burnForGDPR([]))
        .to.be.revertedWithCustomError(certiChain, "BatchNonValido")
        .withArgs(0n);

      const cinquantuno = Array.from({ length: 51 }, (_, i) => ethers.id(`c-${i}`));
      await expect(certiChain.connect(ateneoA).burnForGDPR(cinquantuno))
        .to.be.revertedWithCustomError(certiChain, "BatchNonValido")
        .withArgs(51n);

      await expect(certiChain.connect(ateneoA).burnForGDPR([CERT_ID_1]))
        .to.be.revertedWithCustomError(certiChain, "CertificatoInesistente")
        .withArgs(CERT_ID_1);

      await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);
      await emetti(certiChain, ateneoB, studente1, CERT_ID_2, HASH_2);

      // Atomicità: se il secondo non è autorizzato, fallisce tutto e il primo resta VALID
      await expect(certiChain.connect(ateneoA).burnForGDPR([CERT_ID_1, CERT_ID_2]))
        .to.be.revertedWithCustomError(certiChain, "NonAutorizzato")
        .withArgs(CERT_ID_2, ateneoA.address);
      expect(await certiChain.getStato(CERT_ID_1)).to.equal(StatoCertificato.VALID);

      // Duplicato nello stesso batch: il secondo passaggio trova BURNED_GDPR e fa rollback
      await expect(certiChain.connect(ateneoA).burnForGDPR([CERT_ID_1, CERT_ID_1]))
        .to.be.revertedWithCustomError(certiChain, "StatoNonValido")
        .withArgs(CERT_ID_1, StatoCertificato.BURNED_GDPR);
      expect(await certiChain.getStato(CERT_ID_1)).to.equal(StatoCertificato.VALID);
    });

    it("brucia in batch certificati VALID e REVOKED fino a 50 e aggiorna le letture", async function () {
      const { certiChain, mockMultiSig, ateneoA, studente1, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);

      const ids = [];
      for (let i = 0; i < 50; i++) {
        const id = ethers.id(`gdpr-${i}`);
        ids.push(id);
        await emetti(certiChain, ateneoA, studente1, id, HASH_1);
      }
      // Revoca il secondo certificato per verificare il burn su stato REVOKED
      await certiChain.connect(ateneoA).revoke(ids[1]);

      const tx = await certiChain.connect(ateneoA).burnForGDPR(ids);
      await expect(tx).to.emit(certiChain, "SBTBurned").withArgs(ids[0], 1n);
      await expect(tx).to.emit(certiChain, "SBTBurned").withArgs(ids[1], 2n);
      await expect(tx).to.emit(certiChain, "SBTBurned").withArgs(ids[49], 50n);

      expect(await certiChain.getStato(ids[0])).to.equal(StatoCertificato.BURNED_GDPR);
      expect(await certiChain.getStato(ids[1])).to.equal(StatoCertificato.BURNED_GDPR);
      expect(await certiChain.getCertificateId(1n)).to.equal(ethers.ZeroHash);

      const data = await certiChain.getCertificateData(ids[0]);
      expect(data.status).to.equal(StatoCertificato.BURNED_GDPR);

      await expect(certiChain.getCertificateOwner(ids[0]))
        .to.be.revertedWithCustomError(certiChain, "ERC721NonexistentToken")
        .withArgs(1n);
    });

    it("restituisce compromiseDate su getCertificateData dopo la revoca dell'ateneo", async function () {
      const { certiChain, mockMultiSig, ateneoA, studente1, ISSUER_ROLE } =
        await loadFixture(deployCertiChainIsolatoFixture);
      await accredita(certiChain, mockMultiSig, ISSUER_ROLE, ateneoA, NOME_ATENEO_A);
      await emetti(certiChain, ateneoA, studente1, CERT_ID_1, HASH_1);

      const comp = (await time.latest()) - 50;
      await certiChain
        .connect(mockMultiSig)
        ["revokeRole(bytes32,address,uint64)"](ISSUER_ROLE, ateneoA.address, comp);

      const data = await certiChain.getCertificateData(CERT_ID_1);
      expect(data.compromiseDate).to.equal(BigInt(comp));
    });
  });
});