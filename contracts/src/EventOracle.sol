// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ICommitmentEngine} from "./interfaces/ICommitmentEngine.sol";
import {CascadeTypes} from "./CascadeTypes.sol";

/// @title EventOracle
/// @notice Verifies M-of-N EIP-712 signed attestations of off-chain (GitHub) events, blocks replays,
///         records them as on-chain events and forwards them to the CommitmentEngine.
/// @dev Trust model: attesters are an oracle. This makes events verifiable, replay-protected and replaceable,
///      not trustless (see design doc §10).
contract EventOracle is EIP712, Ownable, ReentrancyGuard {
    struct EventAttestation {
        uint256 projectId; // upstream project the event is about
        uint8 eventType; // CascadeTypes.EventType
        uint8 severity; // CascadeTypes.Severity
        string version; // e.g. "v2.0.0-critical"
        string evidenceURI; // GitHub release URL, or simulated://...
        bytes32 sourceId; // keccak256(GitHub delivery id): dedupe
        uint64 timestamp;
    }

    bytes32 public constant EVENT_ATTESTATION_TYPEHASH = keccak256(
        "EventAttestation(uint256 projectId,uint8 eventType,uint8 severity,string version,string evidenceURI,bytes32 sourceId,uint64 timestamp)"
    );

    ICommitmentEngine public engine;
    mapping(address => bool) public isAttester;
    uint256 public attesterCount;
    uint256 public threshold;
    mapping(bytes32 => bool) public usedSourceId;

    event EventAttested(
        bytes32 indexed eventId, uint256 indexed projectId, uint8 eventType, uint8 severity, string evidenceURI
    );
    event EngineSet(address engine);
    event AttesterAdded(address attester);
    event AttesterRemoved(address attester);
    event ThresholdSet(uint256 threshold);

    error EngineAlreadySet();
    error EngineNotSet();
    error ZeroAddress();
    error InvalidThreshold();
    error AlreadyAttester();
    error NotAttester(address signer);
    error InvalidSignature();
    error DuplicateSigner(address signer);
    error NotEnoughSignatures(uint256 provided, uint256 required);
    error SourceIdUsed(bytes32 sourceId);
    error InvalidEvent();

    /// @param initialOwner Admin of the attester set.
    /// @param attesters Initial attester addresses.
    /// @param threshold_ Signatures required per attestation (1..attesters.length).
    constructor(address initialOwner, address[] memory attesters, uint256 threshold_)
        EIP712("CascadeOracle", "1")
        Ownable(initialOwner)
    {
        for (uint256 i; i < attesters.length; ++i) {
            _addAttester(attesters[i]);
        }
        _setThreshold(threshold_);
    }

    // ───────────────────────────── admin ─────────────────────────────

    /// @notice Wire the CommitmentEngine. Can only be done once.
    function setEngine(address engine_) external onlyOwner {
        if (address(engine) != address(0)) revert EngineAlreadySet();
        if (engine_ == address(0)) revert ZeroAddress();
        engine = ICommitmentEngine(engine_);
        emit EngineSet(engine_);
    }

    /// @notice Add an attester.
    function addAttester(address attester) external onlyOwner {
        _addAttester(attester);
    }

    /// @notice Remove an attester. The remaining set must still satisfy the threshold.
    function removeAttester(address attester) external onlyOwner {
        if (!isAttester[attester]) revert NotAttester(attester);
        if (attesterCount - 1 < threshold) revert InvalidThreshold();
        isAttester[attester] = false;
        --attesterCount;
        emit AttesterRemoved(attester);
    }

    /// @notice Set the number of distinct attester signatures required (1..attesterCount).
    function setThreshold(uint256 threshold_) external onlyOwner {
        _setThreshold(threshold_);
    }

    // ───────────────────────────── attest ─────────────────────────────

    /// @notice EIP-712 digest that attesters sign. Also used as the on-chain eventId.
    function hashAttestation(EventAttestation calldata a) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    EVENT_ATTESTATION_TYPEHASH,
                    a.projectId,
                    a.eventType,
                    a.severity,
                    keccak256(bytes(a.version)),
                    keccak256(bytes(a.evidenceURI)),
                    a.sourceId,
                    a.timestamp
                )
            )
        );
    }

    /// @notice EIP-712 domain separator (exposed for off-chain cross-checks).
    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// @notice Submit an attestation signed by at least `threshold` distinct attesters.
    ///         Anyone (the relayer) may submit; authority comes from the signatures.
    /// @param a The attested event.
    /// @param sigs 65-byte ECDSA signatures over hashAttestation(a). Every signature must be a distinct attester.
    function attest(EventAttestation calldata a, bytes[] calldata sigs) external nonReentrant {
        if (address(engine) == address(0)) revert EngineNotSet();
        if (
            a.eventType == uint8(CascadeTypes.EventType.NONE)
                || a.eventType > uint8(CascadeTypes.EventType.MAINTAINER_INACTIVE)
                || a.severity > uint8(CascadeTypes.Severity.CRITICAL)
        ) revert InvalidEvent();
        if (usedSourceId[a.sourceId]) revert SourceIdUsed(a.sourceId);
        if (sigs.length < threshold) revert NotEnoughSignatures(sigs.length, threshold);

        bytes32 digest = hashAttestation(a);
        address[] memory seen = new address[](sigs.length);
        for (uint256 i; i < sigs.length; ++i) {
            (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, sigs[i]);
            if (err != ECDSA.RecoverError.NoError) revert InvalidSignature();
            if (!isAttester[signer]) revert NotAttester(signer);
            for (uint256 j; j < i; ++j) {
                if (seen[j] == signer) revert DuplicateSigner(signer);
            }
            seen[i] = signer;
        }

        usedSourceId[a.sourceId] = true;
        emit EventAttested(digest, a.projectId, a.eventType, a.severity, a.evidenceURI);
        engine.onEvent(digest, a.projectId, a.eventType, a.severity);
    }

    // ───────────────────────────── internal ─────────────────────────────

    function _addAttester(address attester) private {
        if (attester == address(0)) revert ZeroAddress();
        if (isAttester[attester]) revert AlreadyAttester();
        isAttester[attester] = true;
        ++attesterCount;
        emit AttesterAdded(attester);
    }

    function _setThreshold(uint256 threshold_) private {
        if (threshold_ == 0 || threshold_ > attesterCount) revert InvalidThreshold();
        threshold = threshold_;
        emit ThresholdSet(threshold_);
    }
}
