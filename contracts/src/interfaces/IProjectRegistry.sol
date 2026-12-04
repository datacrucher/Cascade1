// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The subset of ProjectRegistry used by CommitmentEngine.
interface IProjectRegistry {
    function projectCount() external view returns (uint256);
    function isMaintainer(uint256 projectId, address who) external view returns (bool);
    function threshold(uint256 projectId) external view returns (uint8);
    function maintainerCount(uint256 projectId) external view returns (uint256);
}
