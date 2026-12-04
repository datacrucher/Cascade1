// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title CascadeTypes
/// @notice Enums, structs, limits and trigger-key derivation shared by all Cascade contracts.
/// @dev Off-chain mirror: shared/src/constants.ts. Enum order is part of the ABI: never reorder.
library CascadeTypes {
    enum EventType {
        NONE,
        CRITICAL_RELEASE,
        BREAKING_RELEASE,
        MAINTAINER_INACTIVE
    }

    enum Severity {
        LOW,
        MEDIUM,
        HIGH,
        CRITICAL
    }

    enum TriggerKind {
        UPSTREAM_EVENT,
        COMMITMENT_EXECUTED
    }

    enum ActionType {
        RELEASE_BOUNTY,
        MATCH_CLAIMANT,
        PAUSE_STREAM,
        RESUME_STREAM,
        ARM_BOUNTY
    }

    enum State {
        ACTIVE,
        TRIGGERED,
        CLAIMED,
        EXECUTED,
        EXPIRED,
        REFUNDED
    }

    enum ClaimStatus {
        PENDING,
        APPROVED,
        REJECTED
    }

    /// @notice WHEN. For UPSTREAM_EVENT, `projectId` + `eventType` are used; for COMMITMENT_EXECUTED, `sourceCommitmentId`.
    struct Trigger {
        TriggerKind kind;
        uint256 projectId;
        EventType eventType;
        uint256 sourceCommitmentId;
    }

    /// @notice IF.
    struct Condition {
        Severity minSeverity; // only applies to UPSTREAM_EVENT triggers
        bool requiresClaim;
        uint8 approvalsRequired; // M of the owner project's N maintainers (only when requiresClaim)
        uint64 deadline; // unix seconds; after it the funder may refund if not executed
    }

    /// @notice THEN. `streamId` is reserved for PAUSE_STREAM / RESUME_STREAM (P1).
    struct Action {
        ActionType actionType;
        uint256 streamId;
    }

    struct Commitment {
        uint256 ownerProject;
        address funder;
        Trigger trigger;
        Condition condition;
        Action action;
        uint256 amount; // escrowed USDC (6 decimals)
        State state; // stored state; see CommitmentEngine.currentState for the time-derived EXPIRED
        uint8 depth; // cascade depth at which it was triggered
        uint32 pendingClaims;
        bytes32 triggerKey;
        bytes32 cause; // eventId (upstream) or executed-trigger key (cascade)
        uint64 createdAt;
        uint64 triggeredAt;
        uint64 executedAt;
    }

    struct Claim {
        address claimant;
        ClaimStatus status;
        uint8 approvals;
        uint64 submittedAt;
        string prUrl;
    }

    uint8 internal constant MAX_DEPTH = 3;
    uint256 internal constant MAX_SUBSCRIBERS = 10;

    /// @notice keccak256(abi.encode(TriggerKind.UPSTREAM_EVENT, projectId, eventType))
    function upstreamKey(uint256 projectId, uint8 eventType) internal pure returns (bytes32) {
        return keccak256(abi.encode(uint8(TriggerKind.UPSTREAM_EVENT), projectId, eventType));
    }

    /// @notice keccak256(abi.encode(TriggerKind.COMMITMENT_EXECUTED, sourceCommitmentId))
    function executedKey(uint256 sourceCommitmentId) internal pure returns (bytes32) {
        return keccak256(abi.encode(uint8(TriggerKind.COMMITMENT_EXECUTED), sourceCommitmentId));
    }
}
