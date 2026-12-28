// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ICertiChain} from "./interfaces/ICertiChain.sol";

/// @title CertiChain - Registro SBT (ERC-721 non trasferibile) dei titoli di studio
/// @notice Non memorizza mai dati personali, titoli, CID IPFS, Salt o motivazioni on-chain.
contract CertiChain is ERC721, AccessControl, ICertiChain {
    /// @notice Ruolo riservato agli atenei accreditati dal Consorzio.
    bytes32 public constant override ISSUER_ROLE = keccak256("ISSUER_ROLE");

    /// @notice Numero massimo di certificati eliminabili in una singola chiamata GDPR.
    uint256 public constant MAX_BATCH_GDPR = 50;

    struct Certificato {
        bytes32 saltedHash;
        address issuer;
        uint64 timestamp;          // data di emissione; NON cambia con burnAndReissueSBT
        StatoCertificato stato;
        uint256 tokenIdSBT;        // cambia con burnAndReissueSBT
    }

    struct DatiEnte {
        string denominazioneUfficiale;
        uint64 dataAccreditamento; // 0 = mai accreditato
        uint64 dataRevoca;         // 0 = non revocato
        uint64 dataCompromissione; // 0 = nessuna compromissione dichiarata
    }

    mapping(bytes32 => Certificato) private _certificati;
    mapping(address => DatiEnte) private _enti;
    mapping(uint256 => bytes32) private _tokenToCertId;
    uint256 private _nextTokenId;

    /// @param multiSig Indirizzo del contratto MultiSigGovernance, unico titolare di DEFAULT_ADMIN_ROLE.
    constructor(address multiSig) ERC721("CertiChain Certificate", "CERT") {
        if (multiSig == address(0)) {
            revert IndirizzoNonValido();
        }
        _grantRole(DEFAULT_ADMIN_ROLE, multiSig);
        _nextTokenId = 1;
    }

    // ---- Blocco gestione ruoli standard a 2 parametri (D-04) ----

    /// @inheritdoc AccessControl
    function grantRole(bytes32, address) public pure override {
        revert GestioneRuoliDisabilitata();
    }

    /// @inheritdoc AccessControl
    function revokeRole(bytes32, address) public pure override {
        revert GestioneRuoliDisabilitata();
    }

    /// @inheritdoc AccessControl
    function renounceRole(bytes32, address) public pure override {
        revert GestioneRuoliDisabilitata();
    }

    // ---- Governance: solo MultiSigGovernance (DEFAULT_ADMIN_ROLE) ----

    /// @inheritdoc ICertiChain
    function grantRole(
        bytes32 role,
        address account,
        string calldata denominazioneUfficiale
    ) external override onlyRole(DEFAULT_ADMIN_ROLE) {
        if (role != ISSUER_ROLE) {
            revert GestioneRuoliDisabilitata();
        }
        if (account == address(0)) {
            revert IndirizzoNonValido();
        }
        if (bytes(denominazioneUfficiale).length == 0) {
            revert DenominazioneVuota();
        }
        if (_enti[account].dataAccreditamento != 0) {
            revert EnteGiaRegistrato(account);
        }

        _enti[account] = DatiEnte({
            denominazioneUfficiale: denominazioneUfficiale,
            dataAccreditamento: uint64(block.timestamp),
            dataRevoca: 0,
            dataCompromissione: 0
        });
        _grantRole(ISSUER_ROLE, account);
    }

    /// @inheritdoc ICertiChain
    function revokeRole(
        bytes32 role,
        address account,
        uint64 dataCompromissione
    ) external override onlyRole(DEFAULT_ADMIN_ROLE) {
        if (role != ISSUER_ROLE) {
            revert GestioneRuoliDisabilitata();
        }
        if (!hasRole(ISSUER_ROLE, account)) {
            revert EnteNonAccreditato(account);
        }
        if (dataCompromissione > block.timestamp) {
            revert DataCompromissioneFutura();
        }

        _enti[account].dataRevoca = uint64(block.timestamp);
        _enti[account].dataCompromissione = dataCompromissione;
        _revokeRole(ISSUER_ROLE, account);
    }

    // ---- Ciclo di vita del certificato ----

    /// @inheritdoc ICertiChain
    function mintSBT(
        address to,
        bytes32 certificateId,
        bytes32 saltedHash,
        uint256 deadline
    ) external override onlyRole(ISSUER_ROLE) returns (uint256 tokenId) {
        if (block.timestamp > deadline) {
            revert DeadlineSuperata(deadline);
        }
        if (certificateId == bytes32(0) || saltedHash == bytes32(0)) {
            revert ParametroVuoto();
        }
        if (to == address(0)) {
            revert IndirizzoNonValido();
        }
        if (_certificati[certificateId].stato != StatoCertificato.PRELIMINARE) {
            revert CertificatoGiaEsistente(certificateId);
        }

        tokenId = _nextTokenId++;
        uint64 ts = uint64(block.timestamp);

        _certificati[certificateId] = Certificato({
            saltedHash: saltedHash,
            issuer: msg.sender,
            timestamp: ts,
            stato: StatoCertificato.VALID,
            tokenIdSBT: tokenId
        });
        _tokenToCertId[tokenId] = certificateId;

        // Usa _mint (non _safeMint) per evitare chiamate a contratti esterni.
        _mint(to, tokenId);

        emit CertificateIssued(certificateId, msg.sender, to, tokenId, saltedHash, ts);
    }

    /// @inheritdoc ICertiChain
    function revoke(bytes32 certificateId) external override onlyRole(ISSUER_ROLE) {
        Certificato storage cert = _certificati[certificateId];
        if (cert.stato == StatoCertificato.PRELIMINARE) {
            revert CertificatoInesistente(certificateId);
        }
        if (cert.stato != StatoCertificato.VALID) {
            revert StatoNonValido(certificateId, cert.stato);
        }
        if (cert.issuer != msg.sender) {
            revert NonEmittenteOriginale(certificateId, msg.sender);
        }

        cert.stato = StatoCertificato.REVOKED;

        emit CertificateRevoked(certificateId, msg.sender, uint64(block.timestamp));
    }

    /// @inheritdoc ICertiChain
    function burnAndReissueSBT(
        bytes32 certificateId,
        address newStudentWallet
    ) external override returns (uint256 newTokenId) {
        Certificato storage cert = _certificati[certificateId];
        if (cert.stato == StatoCertificato.PRELIMINARE) {
            revert CertificatoInesistente(certificateId);
        }
        if (cert.stato != StatoCertificato.VALID) {
            revert StatoNonValido(certificateId, cert.stato);
        }
        _verificaAutorizzazione(certificateId, cert.issuer);

        uint256 oldTokenId = cert.tokenIdSBT;
        address currentOwner = ownerOf(oldTokenId);
        if (newStudentWallet == address(0) || newStudentWallet == currentOwner) {
            revert IndirizzoNonValido();
        }

        newTokenId = _nextTokenId++;
        cert.tokenIdSBT = newTokenId;
        delete _tokenToCertId[oldTokenId];
        _tokenToCertId[newTokenId] = certificateId;

        // saltedHash e timestamp restano invariati.
        _burn(oldTokenId);
        _mint(newStudentWallet, newTokenId);

        emit SBTReissued(certificateId, newStudentWallet, oldTokenId, newTokenId);
    }

    /// @inheritdoc ICertiChain
    function burnForGDPR(bytes32[] calldata certificateIds) external override {
        uint256 lunghezza = certificateIds.length;
        if (lunghezza == 0 || lunghezza > MAX_BATCH_GDPR) {
            revert BatchNonValido(lunghezza);
        }

        for (uint256 i = 0; i < lunghezza; ++i) {
            bytes32 certificateId = certificateIds[i];
            Certificato storage cert = _certificati[certificateId];

            if (cert.stato == StatoCertificato.PRELIMINARE) {
                revert CertificatoInesistente(certificateId);
            }
            if (cert.stato != StatoCertificato.VALID && cert.stato != StatoCertificato.REVOKED) {
                revert StatoNonValido(certificateId, cert.stato);
            }
            _verificaAutorizzazione(certificateId, cert.issuer);

            uint256 tokenId = cert.tokenIdSBT;
            cert.stato = StatoCertificato.BURNED_GDPR;
            delete _tokenToCertId[tokenId];

            _burn(tokenId);

            emit SBTBurned(certificateId, tokenId);
        }
    }

    // ---- Vincolo Soulbound (blocca trasferimenti e approvazioni) ----

    /// @inheritdoc ERC721
    function approve(address, uint256) public pure override {
        revert TrasferimentoVietato();
    }

    /// @inheritdoc ERC721
    function setApprovalForAll(address, bool) public pure override {
        revert TrasferimentoVietato();
    }

    /// @inheritdoc ERC721
    function _update(
        address to,
        uint256 tokenId,
        address auth
    ) internal override returns (address) {
        address from = _ownerOf(tokenId);
        // Consente solo conio (from == 0) e burn (to == 0); vieta ogni trasferimento.
        if (from != address(0) && to != address(0)) {
            revert TrasferimentoVietato();
        }
        return super._update(to, tokenId, auth);
    }

    // ---- Letture gasless (UC-07, UC-09, UC-10) ----

    /// @inheritdoc ICertiChain
    function getCertificateData(bytes32 certificateId)
        external
        view
        override
        returns (
            bytes32 onChainHash,
            address issuerAddress,
            string memory issuerName,
            StatoCertificato status,
            uint64 timestamp,
            uint64 compromiseDate
        )
    {
        Certificato storage cert = _certificati[certificateId];
        if (cert.stato == StatoCertificato.PRELIMINARE) {
            revert CertificatoInesistente(certificateId);
        }
        DatiEnte storage ente = _enti[cert.issuer];
        return (
            cert.saltedHash,
            cert.issuer,
            ente.denominazioneUfficiale,
            cert.stato,
            cert.timestamp,
            ente.dataCompromissione
        );
    }

    /// @inheritdoc ICertiChain
    function getCertificateOwner(bytes32 certificateId)
        external
        view
        override
        returns (address)
    {
        Certificato storage cert = _certificati[certificateId];
        if (cert.stato == StatoCertificato.PRELIMINARE) {
            revert CertificatoInesistente(certificateId);
        }
        // Dopo burnForGDPR, tokenIdSBT resta memorizzato e ownerOf reverte ERC721NonexistentToken.
        return ownerOf(cert.tokenIdSBT);
    }

    /// @inheritdoc ICertiChain
    function getStato(bytes32 certificateId)
        external
        view
        override
        returns (StatoCertificato)
    {
        return _certificati[certificateId].stato;
    }

    /// @inheritdoc ICertiChain
    function getTokenId(bytes32 certificateId)
        external
        view
        override
        returns (uint256)
    {
        return _certificati[certificateId].tokenIdSBT;
    }

    /// @inheritdoc ICertiChain
    function getCertificateId(uint256 tokenId)
        external
        view
        override
        returns (bytes32)
    {
        return _tokenToCertId[tokenId];
    }

    /// @inheritdoc ICertiChain
    function getEnte(address ente)
        external
        view
        override
        returns (
            string memory denominazioneUfficiale,
            bool accreditato,
            uint64 dataAccreditamento,
            uint64 dataRevoca,
            uint64 dataCompromissione
        )
    {
        DatiEnte storage d = _enti[ente];
        return (
            d.denominazioneUfficiale,
            hasRole(ISSUER_ROLE, ente),
            d.dataAccreditamento,
            d.dataRevoca,
            d.dataCompromissione
        );
    }

    /// @inheritdoc ERC721
    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }

    // ---- Helper interni ----

    /// @notice Se l'emittente ha ancora ISSUER_ROLE può chiamare solo lui; altrimenti solo il Multi-Sig.
    function _verificaAutorizzazione(bytes32 certificateId, address issuer) internal view {
        bool autorizzato = hasRole(ISSUER_ROLE, issuer)
            ? msg.sender == issuer
            : hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
        if (!autorizzato) {
            revert NonAutorizzato(certificateId, msg.sender);
        }
    }
}