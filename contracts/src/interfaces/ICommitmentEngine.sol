// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The entry point EventOracle calls after verifying an attestation.
interface ICommitmentEngine {
    function onEvent(bytes32 eventId, uint256 projectId, uint8 eventType, uint8 severity) external;
}
