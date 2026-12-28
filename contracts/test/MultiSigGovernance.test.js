const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  loadFixture,
  time,
} = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const {
  StatoCertificato,
  TIPI_GOVERNANCE,
  ordinaSigners,
  firmaOrdinata,
  deploySistemaCompletoFixture,
} = require("./helpers");

describe("MultiSigGovernance", function () {
  const PROP_1 = ethers.id("prop-1");
  const PROP_2 = ethers.id("prop-2");
  const PROP_3 = ethers.id("prop-3");
  const PROP_4 = ethers.id("prop-4");
  const CERT_1 = ethers.id("cert-ms-1");
  const CERT_2 = ethers.id("cert-ms-2");
  const HASH_1 = ethers.sha256(ethers.toUtf8Bytes("pdf-ms-1"));
  const HASH_2 = ethers.sha256(ethers.toUtf8Bytes("pdf-ms-2"));
  const NOME_ATENEO = "Università degli Studi di Salerno";

  async function accreditaViaMultiSig(ctx, propostaId, ateneo, nome = NOME_ATENEO) {
    const scadenza = (await time.latest()) + 3600;
    const msg = {
      propostaId,
      tipoAzione: "ACCREDITAMENTO",
      ente: ateneo.address,
      denominazioneUfficiale: nome,
      scadenza,
      favorevole: true,
    };
    const firme = await firmaOrdinata(
      [ctx.garante1, ctx.garante2],
      ctx.domain,
      TIPI_GOVERNANCE.ACCREDITAMENTO,
      msg
    );
    const tx = await ctx.multiSig
      .connect(ctx.relayer)
      .executeAccreditamento(propostaId, ateneo.address, nome, scadenza, firme);
    return { tx, scadenza, msg, firme };
  }

  async function revocaViaMultiSig(ctx, propostaId, ateneo, dataCompromissione = 0) {
    const scadenza = (await time.latest()) + 3600;
    const msg = {
      propostaId,
      tipoAzione: "REVOCA_ENTE",
      ente: ateneo.address,
      dataCompromissione,
      scadenza,
      favorevole: true,
    };
    const firme = await firmaOrdinata(
      [ctx.garante1, ctx.garante3],
      ctx.domain,
      TIPI_GOVERNANCE.REVOCA_ENTE,
      msg
    );
    const tx = await ctx.multiSig
      .connect(ctx.relayer)
      .executeRevocaEnte(propostaId, ateneo.address, dataCompromissione, scadenza, firme);
    return { tx, scadenza, msg, firme };
  }

  describe("Costruttore e collegamento setCertiChain", function () {
    it("rifiuta configurazioni non valide (n=0, m=0, m>n, 2m<=n, zero, duplicati)", async function () {
      const [, , g1, g2, g3, g4] = await ethers.getSigners();
      const MultiSig = await ethers.getContractFactory("MultiSigGovernance");

      await expect(MultiSig.deploy([], 1)).to.be.revertedWithCustomError(
        MultiSig,
        "ConfigurazioneNonValida"
      );
      await expect(MultiSig.deploy([g1.address], 0)).to.be.revertedWithCustomError(
        MultiSig,
        "ConfigurazioneNonValida"
      );
      await expect(MultiSig.deploy([g1.address, g2.address], 3)).to.be.revertedWithCustomError(
        MultiSig,
        "ConfigurazioneNonValida"
      );
      await expect(MultiSig.deploy([g1.address, g2.address], 1)).to.be.revertedWithCustomError(
        MultiSig,
        "ConfigurazioneNonValida"
      );
      await expect(
        MultiSig.deploy([g1.address, g2.address, g3.address, g4.address], 2)
      ).to.be.revertedWithCustomError(MultiSig, "ConfigurazioneNonValida");
      await expect(
        MultiSig.deploy([g1.address, ethers.ZeroAddress, g3.address], 2)
      ).to.be.revertedWithCustomError(MultiSig, "ConfigurazioneNonValida");
      await expect(
        MultiSig.deploy([g1.address, g1.address, g3.address], 2)
      ).to.be.revertedWithCustomError(MultiSig, "ConfigurazioneNonValida");
    });

    it("espone garanti, sogliaQuorum e domainSeparator coerente con Ethers", async function () {
      const { multiSig, domain, garante1, garante2, garante3, estraneo } =
        await loadFixture(deploySistemaCompletoFixture);

      expect(await multiSig.sogliaQuorum()).to.equal(2n);
      expect(await multiSig.getGaranti()).to.deep.equal([
        garante1.address,
        garante2.address,
        garante3.address,
      ]);
      expect(await multiSig.isGarante(garante1.address)).to.equal(true);
      expect(await multiSig.isGarante(estraneo.address)).to.equal(false);
      expect(await multiSig.domainSeparator()).to.equal(
        ethers.TypedDataEncoder.hashDomain(domain)
      );
    });

    it("impone SoloDeployer, indirizzo contratto e chiamata unica su setCertiChain", async function () {
      const [deployer, , g1, g2, g3, estraneo] = await ethers.getSigners();
      const MultiSig = await ethers.getContractFactory("MultiSigGovernance");
      const multiSig = await MultiSig.deploy([g1.address, g2.address, g3.address], 2);
      await multiSig.waitForDeployment();

      // Prima del collegamento le execute revertono NonCollegato
      const scadenza = (await time.latest()) + 3600;
      await expect(
        multiSig.executeAccreditamento(PROP_1, estraneo.address, NOME_ATENEO, scadenza, [])
      ).to.be.revertedWithCustomError(multiSig, "NonCollegato");

      await expect(
        multiSig.connect(estraneo).setCertiChain(estraneo.address)
      ).to.be.revertedWithCustomError(multiSig, "SoloDeployer");

      await expect(
        multiSig.connect(deployer).setCertiChain(ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(multiSig, "ConfigurazioneNonValida");

      // EOA senza bytecode
      await expect(
        multiSig.connect(deployer).setCertiChain(estraneo.address)
      ).to.be.revertedWithCustomError(multiSig, "ConfigurazioneNonValida");

      const CertiChain = await ethers.getContractFactory("CertiChain");
      const certiChain = await CertiChain.deploy(await multiSig.getAddress());
      await certiChain.waitForDeployment();
      const certiAddr = await certiChain.getAddress();

      await expect(multiSig.connect(deployer).setCertiChain(certiAddr))
        .to.emit(multiSig, "CertiChainCollegato")
        .withArgs(certiAddr);

      await expect(
        multiSig.connect(deployer).setCertiChain(certiAddr)
      ).to.be.revertedWithCustomError(multiSig, "GiaCollegato");
    });
  });

  describe("Verifica firme EIP-712, quorum, scadenza e anti-replay", function () {
    it("esegue accreditamento con eventi attesi e blocca replay", async function () {
      const ctx = await loadFixture(deploySistemaCompletoFixture);
      const { tx } = await accreditaViaMultiSig(ctx, PROP_1, ctx.ateneoA);

      await expect(tx)
        .to.emit(ctx.multiSig, "PropostaEseguita")
        .withArgs(PROP_1, ctx.relayer.address);
      await expect(tx)
        .to.emit(ctx.multiSig, "IssuerAccredited")
        .withArgs(PROP_1, ctx.ateneoA.address, NOME_ATENEO);

      expect(await ctx.multiSig.propostaEseguita(PROP_1)).to.equal(true);
      expect(await ctx.certiChain.hasRole(ctx.ISSUER_ROLE, ctx.ateneoA.address)).to.equal(true);

      const scadenza = (await time.latest()) + 3600;
      await expect(
        ctx.multiSig.executeAccreditamento(PROP_1, ctx.ateneoA.address, NOME_ATENEO, scadenza, [])
      )
        .to.be.revertedWithCustomError(ctx.multiSig, "PropostaGiaEseguita")
        .withArgs(PROP_1);
    });

    it("rifiuta firme scadute, quorum insufficiente, voto contrario, non garante e ordine errato", async function () {
      const ctx = await loadFixture(deploySistemaCompletoFixture);
      const scadenzaPassata = (await time.latest()) - 1;

      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          NOME_ATENEO,
          scadenzaPassata,
          []
        )
      )
        .to.be.revertedWithCustomError(ctx.multiSig, "FirmeScadute")
        .withArgs(scadenzaPassata);

      const scadenza = (await time.latest()) + 3600;
      const msg = {
        propostaId: PROP_1,
        tipoAzione: "ACCREDITAMENTO",
        ente: ctx.ateneoA.address,
        denominazioneUfficiale: NOME_ATENEO,
        scadenza,
        favorevole: true,
      };

      const unaFirma = await firmaOrdinata(
        [ctx.garante1],
        ctx.domain,
        TIPI_GOVERNANCE.ACCREDITAMENTO,
        msg
      );
      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          NOME_ATENEO,
          scadenza,
          unaFirma
        )
      )
        .to.be.revertedWithCustomError(ctx.multiSig, "QuorumNonRaggiunto")
        .withArgs(1n, 2n);

      // Voto contrario (favorevole = false) non può valere come approvazione
      const msgContrario = { ...msg, favorevole: false };
      const firmeMiste = [
        await ctx.garante3.signTypedData(ctx.domain, TIPI_GOVERNANCE.ACCREDITAMENTO, msg),
        await ctx.garante1.signTypedData(
          ctx.domain,
          TIPI_GOVERNANCE.ACCREDITAMENTO,
          msgContrario
        ),
      ];
      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          NOME_ATENEO,
          scadenza,
          firmeMiste
        )
      ).to.be.revertedWithCustomError(ctx.multiSig, "FirmatarioNonGarante");

      // Firmatario non garante
      const firmeEstraneo = await firmaOrdinata(
        [ctx.garante1, ctx.estraneo],
        ctx.domain,
        TIPI_GOVERNANCE.ACCREDITAMENTO,
        msg
      );
      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          NOME_ATENEO,
          scadenza,
          firmeEstraneo
        )
      )
        .to.be.revertedWithCustomError(ctx.multiSig, "FirmatarioNonGarante")
        .withArgs(ctx.estraneo.address);

      // Firme in ordine decrescente
      const [piccolo, grande] = ordinaSigners([ctx.garante1, ctx.garante2]);
      const firmeInverse = [
        await grande.signTypedData(ctx.domain, TIPI_GOVERNANCE.ACCREDITAMENTO, msg),
        await piccolo.signTypedData(ctx.domain, TIPI_GOVERNANCE.ACCREDITAMENTO, msg),
      ];
      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          NOME_ATENEO,
          scadenza,
          firmeInverse
        )
      ).to.be.revertedWithCustomError(ctx.multiSig, "FirmeNonOrdinate");

      // Firma duplicata dello stesso garante
      const fDup = await piccolo.signTypedData(ctx.domain, TIPI_GOVERNANCE.ACCREDITAMENTO, msg);
      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          NOME_ATENEO,
          scadenza,
          [fDup, fDup]
        )
      ).to.be.revertedWithCustomError(ctx.multiSig, "FirmeNonOrdinate");

      // Firma malformata (lunghezza errata)
      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          NOME_ATENEO,
          scadenza,
          ["0x1234", "0x5678"]
        )
      ).to.be.revertedWithCustomError(ctx.multiSig, "ECDSAInvalidSignatureLength");

      // Denominazione alterata rispetto a quella firmata
      const firmeValide = await firmaOrdinata(
        [ctx.garante1, ctx.garante2],
        ctx.domain,
        TIPI_GOVERNANCE.ACCREDITAMENTO,
        msg
      );
      await expect(
        ctx.multiSig.executeAccreditamento(
          PROP_1,
          ctx.ateneoA.address,
          `${NOME_ATENEO} `,
          scadenza,
          firmeValide
        )
      ).to.be.revertedWithCustomError(ctx.multiSig, "FirmatarioNonGarante");
    });

    it("accetta anche 3 firme su 3 ordinate e inviate da chiunque", async function () {
      const ctx = await loadFixture(deploySistemaCompletoFixture);
      const scadenza = (await time.latest()) + 3600;
      const msg = {
        propostaId: PROP_1,
        tipoAzione: "ACCREDITAMENTO",
        ente: ctx.ateneoA.address,
        denominazioneUfficiale: NOME_ATENEO,
        scadenza,
        favorevole: true,
      };
      const firme = await firmaOrdinata(
        [ctx.garante1, ctx.garante2, ctx.garante3],
        ctx.domain,
        TIPI_GOVERNANCE.ACCREDITAMENTO,
        msg
      );

      await expect(
        ctx.multiSig
          .connect(ctx.estraneo)
          .executeAccreditamento(PROP_1, ctx.ateneoA.address, NOME_ATENEO, scadenza, firme)
      )
        .to.emit(ctx.multiSig, "IssuerAccredited")
        .withArgs(PROP_1, ctx.ateneoA.address, NOME_ATENEO);
    });
  });

  describe("Revoca ente, riemissione SBT e cancellazione GDPR via Consorzio", function () {
    it("esegue revoca ente con dataCompromissione e rollback se futura", async function () {
      const ctx = await loadFixture(deploySistemaCompletoFixture);
      await accreditaViaMultiSig(ctx, PROP_1, ctx.ateneoA);

      const futura = (await time.latest()) + 7200;
      await expect(
        revocaViaMultiSig(ctx, PROP_2, ctx.ateneoA, futura)
      ).to.be.revertedWithCustomError(ctx.certiChain, "DataCompromissioneFutura");
      expect(await ctx.multiSig.propostaEseguita(PROP_2)).to.equal(false);

      const dataComp = (await time.latest()) - 120;
      const { tx } = await revocaViaMultiSig(ctx, PROP_2, ctx.ateneoA, dataComp);
      await expect(tx)
        .to.emit(ctx.multiSig, "IssuerRevoked")
        .withArgs(PROP_2, ctx.ateneoA.address, BigInt(dataComp));
      expect(await ctx.certiChain.hasRole(ctx.ISSUER_ROLE, ctx.ateneoA.address)).to.equal(false);
    });

    it("esegue burnAndReissueSBT e burnForGDPR dopo revoca dell'ateneo e verifica ordine array", async function () {
      const ctx = await loadFixture(deploySistemaCompletoFixture);
      await accreditaViaMultiSig(ctx, PROP_1, ctx.ateneoA);

      const deadline = (await time.latest()) + 1200;
      await ctx.certiChain
        .connect(ctx.ateneoA)
        .mintSBT(ctx.studente1.address, CERT_1, HASH_1, deadline);
      await ctx.certiChain
        .connect(ctx.ateneoA)
        .mintSBT(ctx.studente1.address, CERT_2, HASH_2, deadline);
      await ctx.certiChain.connect(ctx.ateneoA).revoke(CERT_2);

      // Mentre l'ateneo è ancora attivo, il Multi-Sig viene respinto
      const scadenzaAttivo = (await time.latest()) + 3600;
      const msgReissueAttivo = {
        propostaId: PROP_3,
        tipoAzione: "RIEMISSIONE_SBT",
        certificateId: CERT_1,
        nuovoWallet: ctx.nuovoWallet.address,
        scadenza: scadenzaAttivo,
        favorevole: true,
      };
      const firmeReissue = await firmaOrdinata(
        [ctx.garante2, ctx.garante3],
        ctx.domain,
        TIPI_GOVERNANCE.RIEMISSIONE_SBT,
        msgReissueAttivo
      );
      await expect(
        ctx.multiSig.executeBurnAndReissueSBT(
          PROP_3,
          CERT_1,
          ctx.nuovoWallet.address,
          scadenzaAttivo,
          firmeReissue
        )
      )
        .to.be.revertedWithCustomError(ctx.certiChain, "NonAutorizzato")
        .withArgs(CERT_1, await ctx.multiSig.getAddress());

      // Revoca ateneo: ora il Consorzio può operare
      await revocaViaMultiSig(ctx, PROP_2, ctx.ateneoA, 0);

      const newTokenId = await ctx.multiSig.executeBurnAndReissueSBT.staticCall(
        PROP_3,
        CERT_1,
        ctx.nuovoWallet.address,
        scadenzaAttivo,
        firmeReissue
      );
      expect(newTokenId).to.equal(3n);

      const txReissue = await ctx.multiSig
        .connect(ctx.relayer)
        .executeBurnAndReissueSBT(
          PROP_3,
          CERT_1,
          ctx.nuovoWallet.address,
          scadenzaAttivo,
          firmeReissue
        );
      await expect(txReissue)
        .to.emit(ctx.multiSig, "PropostaEseguita")
        .withArgs(PROP_3, ctx.relayer.address);
      await expect(txReissue)
        .to.emit(ctx.certiChain, "SBTReissued")
        .withArgs(CERT_1, ctx.nuovoWallet.address, 1n, 3n);

      // GDPR batch: ordine certificateIds fa parte dell'hash EIP-712
      const scadenzaGdpr = (await time.latest()) + 3600;
      const msgGdpr = {
        propostaId: PROP_4,
        tipoAzione: "CANCELLAZIONE_GDPR",
        certificateIds: [CERT_1, CERT_2],
        scadenza: scadenzaGdpr,
        favorevole: true,
      };
      const firmeGdpr = await firmaOrdinata(
        [ctx.garante1, ctx.garante3],
        ctx.domain,
        TIPI_GOVERNANCE.CANCELLAZIONE_GDPR,
        msgGdpr
      );

      await expect(
        ctx.multiSig.executeBurnForGDPR(
          PROP_4,
          [CERT_2, CERT_1],
          scadenzaGdpr,
          firmeGdpr
        )
      ).to.be.revertedWithCustomError(ctx.multiSig, "FirmatarioNonGarante");

      const txGdpr = await ctx.multiSig
        .connect(ctx.relayer)
        .executeBurnForGDPR(PROP_4, [CERT_1, CERT_2], scadenzaGdpr, firmeGdpr);
      await expect(txGdpr)
        .to.emit(ctx.multiSig, "PropostaEseguita")
        .withArgs(PROP_4, ctx.relayer.address);
      await expect(txGdpr).to.emit(ctx.certiChain, "SBTBurned").withArgs(CERT_1, 3n);
      await expect(txGdpr).to.emit(ctx.certiChain, "SBTBurned").withArgs(CERT_2, 2n);

      expect(await ctx.certiChain.getStato(CERT_1)).to.equal(StatoCertificato.BURNED_GDPR);
      expect(await ctx.certiChain.getStato(CERT_2)).to.equal(StatoCertificato.BURNED_GDPR);
    });
  });
});