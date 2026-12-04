// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IFundingStream (P1)
/// @notice Minimal linear per-second stream (project → maintainer) that CommitmentEngine can pause/resume
///         via PAUSE_STREAM / RESUME_STREAM actions. Implementation is P1 scope (§11).
interface IFundingStream {
    event StreamCreated(
        uint256 indexed streamId,
        address indexed funder,
        address indexed recipient,
        uint256 ratePerSecond,
        uint256 deposit
    );
    event StreamPaused(uint256 indexed streamId);
    event StreamResumed(uint256 indexed streamId);
    event Withdrawn(uint256 indexed streamId, address indexed recipient, uint256 amount);

    /// @notice Create a stream funded with `deposit` USDC, paying `ratePerSecond` to `recipient`.
    function createStream(address recipient, uint256 ratePerSecond, uint256 deposit) external returns (uint256 streamId);

    /// @notice Stop accrual. Only callable by the CommitmentEngine.
    function pause(uint256 streamId) external;

    /// @notice Restart accrual. Only callable by the CommitmentEngine.
    function resume(uint256 streamId) external;

    /// @notice Recipient withdraws everything accrued so far.
    function withdraw(uint256 streamId) external returns (uint256 amount);

    /// @notice Amount currently withdrawable by the recipient.
    function withdrawable(uint256 streamId) external view returns (uint256);
}
