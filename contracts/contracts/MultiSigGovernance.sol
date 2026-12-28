// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ICertiChain} from "./interfaces/ICertiChain.sol";

/// @title Governance Multi-Sig m su n basata su firme off-chain EIP-712
/// @notice Unico detentore di DEFAULT_ADMIN_ROLE sul contratto CertiChain.
contract MultiSigGovernance is EIP712 {
    bytes32 private constant _ISSUER_ROLE = keccak256("ISSUER_ROLE");

    // Typehash EIP-712 allineati alla lettera a shared/eip712.json (§4.5)
    bytes32 private constant _TYPEHASH_ACCREDITAMENTO = keccak256(
        "PropostaAccreditamento(bytes32 propostaId,string tipoAzione,address ente,string denominazioneUfficiale,uint256 scadenza,bool favorevole)"
    );
    bytes32 private constant _TYPEHASH_REVOCA_ENTE = keccak256(
        "PropostaRevocaEnte(bytes32 propostaId,string tipoAzione,address ente,uint256 dataCompromissione,uint256 scadenza,bool favorevole)"
    );
    bytes32 private constant _TYPEHASH_RIEMISSIONE_SBT = keccak256(
        "PropostaRiemissioneSBT(bytes32 propostaId,string tipoAzione,bytes32 certificateId,address nuovoWallet,uint256 scadenza,bool favorevole)"
    );
    bytes32 private constant _TYPEHASH_CANCELLAZIONE_GDPR = keccak256(
        "PropostaCancellazioneGDPR(bytes32 propostaId,string tipoAzione,bytes32[] certificateIds,uint256 scadenza,bool favorevole)"
    );

    bytes32 private constant _AZIONE_ACCREDITAMENTO = keccak256("ACCREDITAMENTO");
    bytes32 private constant _AZIONE_REVOCA_ENTE = keccak256("REVOCA_ENTE");
    bytes32 private constant _AZIONE_RIEMISSIONE_SBT = keccak256("RIEMISSIONE_SBT");
    bytes32 private constant _AZIONE_CANCELLAZIONE_GDPR = keccak256("CANCELLAZIONE_GDPR");

    // ---- Stato pubblico ----
    ICertiChain public certiChain;
    uint256 public immutable sogliaQuorum;
    mapping(address => bool) public isGarante;
    mapping(bytes32 => bool) public propostaEseguita;

    // ---- Stato privato ----
    address private immutable _deployer;
    address[] private _garanti;

    // ---- Eventi ----
    event CertiChainCollegato(address indexed certiChain);
    event IssuerAccredited(
        bytes32 indexed propostaId,
        address indexed ente,
        string denominazioneUfficiale
    );
    event IssuerRevoked(
        bytes32 indexed propostaId,
        address indexed ente,
        uint64 dataCompromissione
    );
    event PropostaEseguita(bytes32 indexed propostaId, address indexed relayer);

    // ---- Errori ----
    error ConfigurazioneNonValida();
    error SoloDeployer();
    error GiaCollegato();
    error NonCollegato();
    error PropostaGiaEseguita(bytes32 propostaId);
    error FirmeScadute(uint256 scadenza);
    error QuorumNonRaggiunto(uint256 firme, uint256 soglia);
    error FirmatarioNonGarante(address firmatario);
    error FirmeNonOrdinate();

    /// @param garanti Indirizzi dei Garanti del Consorzio (n >= 1, nessun zero né duplicato).
    /// @param soglia Soglia minima m con m <= n e 2m > n (maggioranza assoluta).
    constructor(
        address[] memory garanti,
        uint256 soglia
    ) EIP712("CertiChain Governance", "1") {
        uint256 n = garanti.length;
        // soglia <= n / 2 equivale a 2 * soglia <= n senza rischio di overflow.
        if (n == 0 || soglia > n || soglia <= n / 2) {
            revert ConfigurazioneNonValida();
        }

        for (uint256 i = 0; i < n; ++i) {
            address g = garanti[i];
            if (g == address(0) || isGarante[g]) {
                revert ConfigurazioneNonValida();
            }
            isGarante[g] = true;
            _garanti.push(g);
        }

        sogliaQuorum = soglia;
        _deployer = msg.sender;
    }

    /// @notice Collega il contratto CertiChain una sola volta (solo deployer, solo verso un contratto).
    function setCertiChain(address indirizzo) external {
        if (msg.sender != _deployer) {
            revert SoloDeployer();
        }
        if (address(certiChain) != address(0)) {
            revert GiaCollegato();
        }
        if (indirizzo.code.length == 0) {
            revert ConfigurazioneNonValida();
        }

        certiChain = ICertiChain(indirizzo);
        emit CertiChainCollegato(indirizzo);
    }

    /// @notice Esegue un accreditamento approvato dal quorum (UC-01).
    function executeAccreditamento(
        bytes32 propostaId,
        address ente,
        string calldata denominazioneUfficiale,
        uint256 scadenza,
        bytes[] calldata firme
    ) external {
        bytes32 structHash = keccak256(
            abi.encode(
                _TYPEHASH_ACCREDITAMENTO,
                propostaId,
                _AZIONE_ACCREDITAMENTO,
                ente,
                keccak256(bytes(denominazioneUfficiale)),
                scadenza,
                true
            )
        );
        _validaEMarcaEseguita(propostaId, scadenza, structHash, firme);

        emit PropostaEseguita(propostaId, msg.sender);
        emit IssuerAccredited(propostaId, ente, denominazioneUfficiale);
        certiChain.grantRole(_ISSUER_ROLE, ente, denominazioneUfficiale);
    }

    /// @notice Esegue la revoca di un ente approvata dal quorum (UC-02).
    function executeRevocaEnte(
        bytes32 propostaId,
        address ente,
        uint64 dataCompromissione,
        uint256 scadenza,
        bytes[] calldata firme
    ) external {
        bytes32 structHash = keccak256(
            abi.encode(
                _TYPEHASH_REVOCA_ENTE,
                propostaId,
                _AZIONE_REVOCA_ENTE,
                ente,
                uint256(dataCompromissione),
                scadenza,
                true
            )
        );
        _validaEMarcaEseguita(propostaId, scadenza, structHash, firme);

        emit PropostaEseguita(propostaId, msg.sender);
        emit IssuerRevoked(propostaId, ente, dataCompromissione);
        certiChain.revokeRole(_ISSUER_ROLE, ente, dataCompromissione);
    }

    /// @notice Esegue la riemissione SBT per conto di un ateneo revocato (UC-05).
    function executeBurnAndReissueSBT(
        bytes32 propostaId,
        bytes32 certificateId,
        address nuovoWallet,
        uint256 scadenza,
        bytes[] calldata firme
    ) external returns (uint256 newTokenId) {
        bytes32 structHash = keccak256(
            abi.encode(
                _TYPEHASH_RIEMISSIONE_SBT,
                propostaId,
                _AZIONE_RIEMISSIONE_SBT,
                certificateId,
                nuovoWallet,
                scadenza,
                true
            )
        );
        _validaEMarcaEseguita(propostaId, scadenza, structHash, firme);

        emit PropostaEseguita(propostaId, msg.sender);
        return certiChain.burnAndReissueSBT(certificateId, nuovoWallet);
    }

    /// @notice Esegue il burn GDPR per conto di un ateneo revocato (UC-06).
    function executeBurnForGDPR(
        bytes32 propostaId,
        bytes32[] calldata certificateIds,
        uint256 scadenza,
        bytes[] calldata firme
    ) external {
        bytes32 structHash = keccak256(
            abi.encode(
                _TYPEHASH_CANCELLAZIONE_GDPR,
                propostaId,
                _AZIONE_CANCELLAZIONE_GDPR,
                keccak256(abi.encodePacked(certificateIds)),
                scadenza,
                true
            )
        );
        _validaEMarcaEseguita(propostaId, scadenza, structHash, firme);

        emit PropostaEseguita(propostaId, msg.sender);
        certiChain.burnForGDPR(certificateIds);
    }

    /// @notice Restituisce l'elenco dei Garanti configurati al deploy.
    function getGaranti() external view returns (address[] memory) {
        return _garanti;
    }

    /// @notice Restituisce il domain separator EIP-712 corrente.
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---- Validazione comune nell'ordine di §4.4 ----

    function _validaEMarcaEseguita(
        bytes32 propostaId,
        uint256 scadenza,
        bytes32 structHash,
        bytes[] calldata firme
    ) internal {
        if (address(certiChain) == address(0)) {
            revert NonCollegato();
        }
        if (propostaEseguita[propostaId]) {
            revert PropostaGiaEseguita(propostaId);
        }
        if (block.timestamp > scadenza) {
            revert FirmeScadute(scadenza);
        }
        if (firme.length < sogliaQuorum) {
            revert QuorumNonRaggiunto(firme.length, sogliaQuorum);
        }

        bytes32 digest = _hashTypedDataV4(structHash);
        address precedente = address(0);

        for (uint256 i = 0; i < firme.length; ++i) {
            address firmatario = ECDSA.recover(digest, firme[i]);
            if (!isGarante[firmatario]) {
                revert FirmatarioNonGarante(firmatario);
            }
            if (firmatario <= precedente) {
                revert FirmeNonOrdinate();
            }
            precedente = firmatario;
        }

        propostaEseguita[propostaId] = true;
    }
}