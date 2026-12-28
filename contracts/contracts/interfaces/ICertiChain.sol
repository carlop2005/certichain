// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title Interfaccia del contratto principale CertiChain
/// @notice Usata da MultiSigGovernance e dagli strumenti di verifica off-chain.
interface ICertiChain {
    /// @notice 0 = PRELIMINARE indica che il certificato non esiste ancora on-chain.
    enum StatoCertificato { PRELIMINARE, VALID, REVOKED, BURNED_GDPR }

    // ---- Eventi ----
    event CertificateIssued(
        bytes32 indexed certificateId,
        address indexed issuer,
        address indexed studentWallet,
        uint256 tokenId,
        bytes32 saltedHash,
        uint64 timestamp
    );
    event CertificateRevoked(
        bytes32 indexed certificateId,
        address indexed issuer,
        uint64 timestamp
    );
    event SBTReissued(
        bytes32 indexed certificateId,
        address indexed newWallet,
        uint256 oldTokenId,
        uint256 newTokenId
    );
    event SBTBurned(
        bytes32 indexed certificateId,
        uint256 tokenId
    );

    // ---- Errori ----
    error GestioneRuoliDisabilitata();
    error IndirizzoNonValido();
    error DenominazioneVuota();
    error EnteGiaRegistrato(address ente);
    error EnteNonAccreditato(address ente);
    error DataCompromissioneFutura();
    error DeadlineSuperata(uint256 deadline);
    error ParametroVuoto();
    error BatchNonValido(uint256 lunghezza);
    error CertificatoGiaEsistente(bytes32 certificateId);
    error CertificatoInesistente(bytes32 certificateId);
    error StatoNonValido(bytes32 certificateId, StatoCertificato stato);
    error NonEmittenteOriginale(bytes32 certificateId, address chiamante);
    error NonAutorizzato(bytes32 certificateId, address chiamante);
    error TrasferimentoVietato();

    // ---- Governance: solo MultiSigGovernance ----
    function ISSUER_ROLE() external view returns (bytes32);
    function grantRole(bytes32 role, address account, string calldata denominazioneUfficiale) external;
    function revokeRole(bytes32 role, address account, uint64 dataCompromissione) external;

    // ---- Ciclo di vita del certificato ----
    function mintSBT(
        address to,
        bytes32 certificateId,
        bytes32 saltedHash,
        uint256 deadline
    ) external returns (uint256 tokenId);
    function revoke(bytes32 certificateId) external;
    function burnAndReissueSBT(
        bytes32 certificateId,
        address newStudentWallet
    ) external returns (uint256 newTokenId);
    function burnForGDPR(bytes32[] calldata certificateIds) external;

    // ---- Letture gasless (UC-07, UC-09, UC-10) ----
    function getCertificateData(bytes32 certificateId) external view returns (
        bytes32 onChainHash,
        address issuerAddress,
        string memory issuerName,
        StatoCertificato status,
        uint64 timestamp,
        uint64 compromiseDate
    );
    function getCertificateOwner(bytes32 certificateId) external view returns (address);
    function getStato(bytes32 certificateId) external view returns (StatoCertificato);
    function getTokenId(bytes32 certificateId) external view returns (uint256);
    function getCertificateId(uint256 tokenId) external view returns (bytes32);
    function getEnte(address ente) external view returns (
        string memory denominazioneUfficiale,
        bool accreditato,
        uint64 dataAccreditamento,
        uint64 dataRevoca,
        uint64 dataCompromissione
    );
}