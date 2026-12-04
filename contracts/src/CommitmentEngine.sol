// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ICommitmentEngine} from "./interfaces/ICommitmentEngine.sol";
import {IProjectRegistry} from "./interfaces/IProjectRegistry.sol";
import {CascadeTypes} from "./CascadeTypes.sol";

/// @title CommitmentEngine
/// @notice Escrow-backed WHEN / IF / THEN commitments between open-source projects.
///         Commitments are triggered by oracle events or by another commitment's execution, and the
///         resulting chain of reactions ("cascade") runs atomically in a single transaction.
/// @dev Safety: every commitment executes at most once (ACTIVE → … → EXECUTED), so subscription cycles
///      cannot loop; MAX_DEPTH bounds recursion; MAX_SUBSCRIBERS bounds fan-out per trigger key.
contract CommitmentEngine is ICommitmentEngine, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using CascadeTypes for *;

    IERC20 public immutable usdc;
    IProjectRegistry public immutable registry;
    address public immutable oracle;

    uint256 private _count;
    mapping(uint256 => CascadeTypes.Commitment) private _commitments;
    mapping(uint256 => CascadeTypes.Claim[]) private _claims;
    mapping(bytes32 => uint256[]) private _subscribers;

    /// @notice hasApproved[commitmentId][claimIdx][maintainer]
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) public hasApproved;
    /// @notice Who received the payout when a commitment executed (read by MATCH_CLAIMANT subscribers).
    mapping(uint256 => address) public executedRecipient;
    /// @notice Sum of escrow held for live (not executed / refunded) commitments. Always == usdc.balanceOf(this).
    uint256 public totalEscrowed;

    event CommitmentCreated(uint256 indexed id, uint256 indexed ownerProject, bytes32 triggerKey, uint256 amount);
    event CommitmentTriggered(uint256 indexed id, bytes32 indexed cause, uint8 depth);
    event ClaimSubmitted(uint256 indexed id, uint256 claimIdx, address claimant, string prUrl);
    event ClaimApproved(uint256 indexed id, uint256 claimIdx, address maintainer);
    event ClaimRejected(uint256 indexed id, uint256 claimIdx, address maintainer);
    event CommitmentExecuted(uint256 indexed id, address indexed recipient, uint256 amount, uint8 depth);
    event CommitmentRefunded(uint256 indexed id, uint256 amount);

    error NotOracle();
    error NotMaintainer();
    error NotFunder();
    error ZeroAmount();
    error InvalidDeadline();
    error InvalidTrigger();
    error InvalidRule();
    error UnsupportedAction();
    error InvalidApprovals();
    error TooManySubscribers();
    error UnknownCommitment(uint256 id);
    error InvalidState(CascadeTypes.State state);
    error DeadlinePassed();
    error DeadlineNotPassed();
    error ClaimNotRequired();
    error EmptyPrUrl();
    error UnknownClaim(uint256 claimIdx);
    error ClaimNotPending();
    error SelfApproval();
    error AlreadyApproved();

    modifier onlyOracle() {
        if (msg.sender != oracle) revert NotOracle();
        _;
    }

    error ZeroAddress();

    constructor(IERC20 usdc_, IProjectRegistry registry_, address oracle_) {
        if (address(usdc_) == address(0) || address(registry_) == address(0) || oracle_ == address(0)) {
            revert ZeroAddress();
        }
        usdc = usdc_;
        registry = registry_;
        oracle = oracle_;
    }

    // ───────────────────────────── create ─────────────────────────────

    /// @notice Create a commitment for `ownerProject` and pull `escrowAmount` USDC from the caller into escrow.
    /// @dev Caller must be a maintainer of `ownerProject` and must have approved this contract for `escrowAmount`.
    ///      P0 rules: RELEASE_BOUNTY requires a claim; MATCH_CLAIMANT must be triggered by COMMITMENT_EXECUTED and
    ///      auto-executes (no claim). PAUSE_STREAM / RESUME_STREAM / ARM_BOUNTY are P1 and rejected.
    /// @param ownerProject Registry id of the project making the commitment.
    /// @param t WHEN: upstream event (projectId + eventType) or execution of `sourceCommitmentId`.
    /// @param c IF: severity filter, claim requirement, approvals (>= project threshold, <= maintainer count), deadline.
    /// @param a THEN: action type.
    /// @param escrowAmount USDC (6 decimals) locked until execution or refund.
    /// @return id The new commitment id (ids start at 1).
    function createCommitment(
        uint256 ownerProject,
        CascadeTypes.Trigger calldata t,
        CascadeTypes.Condition calldata c,
        CascadeTypes.Action calldata a,
        uint256 escrowAmount
    ) external nonReentrant returns (uint256 id) {
        if (!registry.isMaintainer(ownerProject, msg.sender)) revert NotMaintainer();
        if (escrowAmount == 0) revert ZeroAmount();
        if (c.deadline <= block.timestamp) revert InvalidDeadline();
        bytes32 key = _triggerKeyOf(t);
        _validateRule(ownerProject, t, c, a);

        uint256[] storage subs = _subscribers[key];
        if (subs.length >= CascadeTypes.MAX_SUBSCRIBERS) revert TooManySubscribers();

        id = ++_count;
        CascadeTypes.Commitment storage cm = _commitments[id];
        cm.ownerProject = ownerProject;
        cm.funder = msg.sender;
        cm.trigger = t;
        cm.condition = c;
        cm.action = a;
        cm.amount = escrowAmount;
        cm.triggerKey = key;
        cm.createdAt = uint64(block.timestamp);
        // cm.state defaults to ACTIVE

        subs.push(id);
        totalEscrowed += escrowAmount;
        emit CommitmentCreated(id, ownerProject, key, escrowAmount);

        usdc.safeTransferFrom(msg.sender, address(this), escrowAmount);
    }

    // ───────────────────────────── trigger ─────────────────────────────

    /// @notice Called by EventOracle for every verified attestation. Triggers matching ACTIVE commitments at depth 0.
    function onEvent(bytes32 eventId, uint256 projectId, uint8 eventType, uint8 severity)
        external
        nonReentrant
        onlyOracle
    {
        _dispatch(CascadeTypes.upstreamKey(projectId, eventType), eventId, 0, severity);
    }

    // ───────────────────────────── claims ─────────────────────────────

    /// @notice Submit work (e.g. a migration PR) against a TRIGGERED / CLAIMED commitment. Claimant = msg.sender.
    function submitClaim(uint256 id, string calldata prUrl) external nonReentrant {
        CascadeTypes.Commitment storage c = _get(id);
        if (c.state != CascadeTypes.State.TRIGGERED && c.state != CascadeTypes.State.CLAIMED) {
            revert InvalidState(c.state);
        }
        if (block.timestamp > c.condition.deadline) revert DeadlinePassed();
        if (!c.condition.requiresClaim) revert ClaimNotRequired();
        if (bytes(prUrl).length == 0) revert EmptyPrUrl();

        uint256 claimIdx = _claims[id].length;
        _claims[id].push(
            CascadeTypes.Claim({
                claimant: msg.sender,
                status: CascadeTypes.ClaimStatus.PENDING,
                approvals: 0,
                submittedAt: uint64(block.timestamp),
                prUrl: prUrl
            })
        );
        ++c.pendingClaims;
        c.state = CascadeTypes.State.CLAIMED;
        emit ClaimSubmitted(id, claimIdx, msg.sender, prUrl);
    }

    /// @notice Approve a pending claim. Needs `approvalsRequired` distinct maintainers of the owner project;
    ///         the approval that reaches the threshold executes the commitment (and its cascade) in this tx.
    function approveClaim(uint256 id, uint256 claimIdx) external nonReentrant {
        CascadeTypes.Commitment storage c = _get(id);
        if (c.state != CascadeTypes.State.CLAIMED) revert InvalidState(c.state);
        if (block.timestamp > c.condition.deadline) revert DeadlinePassed();
        if (!registry.isMaintainer(c.ownerProject, msg.sender)) revert NotMaintainer();
        CascadeTypes.Claim storage cl = _claimAt(id, claimIdx);
        if (cl.status != CascadeTypes.ClaimStatus.PENDING) revert ClaimNotPending();
        if (cl.claimant == msg.sender) revert SelfApproval();
        if (hasApproved[id][claimIdx][msg.sender]) revert AlreadyApproved();

        hasApproved[id][claimIdx][msg.sender] = true;
        ++cl.approvals;
        emit ClaimApproved(id, claimIdx, msg.sender);

        if (cl.approvals >= c.condition.approvalsRequired) {
            cl.status = CascadeTypes.ClaimStatus.APPROVED;
            --c.pendingClaims;
            _execute(id, cl.claimant, c.depth);
        }
    }

    /// @notice Reject a pending claim (any single maintainer). With no pending claims left, state returns to TRIGGERED.
    function rejectClaim(uint256 id, uint256 claimIdx) external nonReentrant {
        CascadeTypes.Commitment storage c = _get(id);
        if (c.state != CascadeTypes.State.CLAIMED) revert InvalidState(c.state);
        if (!registry.isMaintainer(c.ownerProject, msg.sender)) revert NotMaintainer();
        CascadeTypes.Claim storage cl = _claimAt(id, claimIdx);
        if (cl.status != CascadeTypes.ClaimStatus.PENDING) revert ClaimNotPending();

        cl.status = CascadeTypes.ClaimStatus.REJECTED;
        if (--c.pendingClaims == 0) c.state = CascadeTypes.State.TRIGGERED;
        emit ClaimRejected(id, claimIdx, msg.sender);
    }

    // ───────────────────────────── refund ─────────────────────────────

    /// @notice Funder reclaims the escrow after the deadline if the commitment never executed.
    function refund(uint256 id) external nonReentrant {
        CascadeTypes.Commitment storage c = _get(id);
        if (msg.sender != c.funder) revert NotFunder();
        if (block.timestamp <= c.condition.deadline) revert DeadlineNotPassed();
        if (c.state == CascadeTypes.State.EXECUTED || c.state == CascadeTypes.State.REFUNDED) {
            revert InvalidState(c.state);
        }

        uint256 amount = c.amount;
        c.state = CascadeTypes.State.REFUNDED;
        totalEscrowed -= amount;
        emit CommitmentRefunded(id, amount);

        usdc.safeTransfer(msg.sender, amount);
    }

    // ───────────────────────────── views ─────────────────────────────

    /// @notice Number of commitments; valid ids are 1..commitmentCount().
    function commitmentCount() external view returns (uint256) {
        return _count;
    }

    /// @notice Full commitment record (stored state; see currentState for EXPIRED).
    function getCommitment(uint256 id) external view returns (CascadeTypes.Commitment memory) {
        return _get(id);
    }

    /// @notice All claims ever submitted for `id`.
    function getClaims(uint256 id) external view returns (CascadeTypes.Claim[] memory) {
        _get(id);
        return _claims[id];
    }

    /// @notice State including the time-derived EXPIRED (ACTIVE / TRIGGERED / CLAIMED past the deadline).
    function currentState(uint256 id) external view returns (CascadeTypes.State) {
        CascadeTypes.Commitment storage c = _get(id);
        if (
            block.timestamp > c.condition.deadline
                && (c.state == CascadeTypes.State.ACTIVE
                    || c.state == CascadeTypes.State.TRIGGERED
                    || c.state == CascadeTypes.State.CLAIMED)
        ) return CascadeTypes.State.EXPIRED;
        return c.state;
    }

    /// @notice Commitment ids subscribed to `key`.
    function getSubscribers(bytes32 key) external view returns (uint256[] memory) {
        return _subscribers[key];
    }

    /// @notice keccak256(abi.encode(UPSTREAM_EVENT, projectId, eventType))
    function upstreamKey(uint256 projectId, uint8 eventType) external pure returns (bytes32) {
        return CascadeTypes.upstreamKey(projectId, eventType);
    }

    /// @notice keccak256(abi.encode(COMMITMENT_EXECUTED, sourceCommitmentId))
    function executedKey(uint256 sourceCommitmentId) external pure returns (bytes32) {
        return CascadeTypes.executedKey(sourceCommitmentId);
    }

    // ───────────────────────────── cascade core (§6) ─────────────────────────────

    /// @dev Trigger every ACTIVE, unexpired subscriber of `key`; auto-execute those that need no claim.
    ///      Non-ACTIVE subscribers are skipped: this is what makes cycles and repeated events safe.
    function _dispatch(bytes32 key, bytes32 cause, uint8 depth, uint8 severity) private {
        uint256[] storage subs = _subscribers[key];
        uint256 n = subs.length;
        for (uint256 i; i < n; ++i) {
            uint256 id = subs[i];
            CascadeTypes.Commitment storage c = _commitments[id];
            if (c.state != CascadeTypes.State.ACTIVE) continue;
            if (block.timestamp > c.condition.deadline) continue;
            if (c.trigger.kind == CascadeTypes.TriggerKind.UPSTREAM_EVENT && severity < uint8(c.condition.minSeverity))
            {
                continue;
            }

            c.state = CascadeTypes.State.TRIGGERED;
            c.depth = depth;
            c.cause = cause;
            c.triggeredAt = uint64(block.timestamp);
            emit CommitmentTriggered(id, cause, depth);

            if (!c.condition.requiresClaim) {
                // P0: the only no-claim action is MATCH_CLAIMANT → pay whoever the source paid.
                _execute(id, executedRecipient[c.trigger.sourceCommitmentId], depth);
            }
        }
    }

    /// @dev Effects first (CEI), then the transfer, then the follow-on dispatch (bounded by MAX_DEPTH).
    function _execute(uint256 id, address recipient, uint8 depth) private {
        CascadeTypes.Commitment storage c = _commitments[id];
        uint256 amount = c.amount;
        c.state = CascadeTypes.State.EXECUTED;
        c.executedAt = uint64(block.timestamp);
        executedRecipient[id] = recipient;
        totalEscrowed -= amount;

        usdc.safeTransfer(recipient, amount);
        emit CommitmentExecuted(id, recipient, amount, depth);

        if (depth < CascadeTypes.MAX_DEPTH) {
            bytes32 key = CascadeTypes.executedKey(id);
            _dispatch(key, key, depth + 1, uint8(CascadeTypes.Severity.CRITICAL));
        }
    }

    // ───────────────────────────── internal helpers ─────────────────────────────

    function _triggerKeyOf(CascadeTypes.Trigger calldata t) private view returns (bytes32) {
        if (t.kind == CascadeTypes.TriggerKind.UPSTREAM_EVENT) {
            if (t.projectId == 0 || t.projectId > registry.projectCount()) revert InvalidTrigger();
            if (t.eventType == CascadeTypes.EventType.NONE) revert InvalidTrigger();
            return CascadeTypes.upstreamKey(t.projectId, uint8(t.eventType));
        }
        // COMMITMENT_EXECUTED: any non-zero id, including ones not created yet (so cycles are expressible
        // and provably harmless).
        if (t.sourceCommitmentId == 0) revert InvalidTrigger();
        return CascadeTypes.executedKey(t.sourceCommitmentId);
    }

    function _validateRule(
        uint256 ownerProject,
        CascadeTypes.Trigger calldata t,
        CascadeTypes.Condition calldata c,
        CascadeTypes.Action calldata a
    ) private view {
        if (a.actionType == CascadeTypes.ActionType.RELEASE_BOUNTY) {
            if (!c.requiresClaim) revert InvalidRule();
        } else if (a.actionType == CascadeTypes.ActionType.MATCH_CLAIMANT) {
            if (t.kind != CascadeTypes.TriggerKind.COMMITMENT_EXECUTED || c.requiresClaim) revert InvalidRule();
        } else {
            revert UnsupportedAction(); // PAUSE_STREAM / RESUME_STREAM / ARM_BOUNTY: P1
        }

        if (c.requiresClaim) {
            if (
                c.approvalsRequired < registry.threshold(ownerProject)
                    || c.approvalsRequired > registry.maintainerCount(ownerProject)
            ) revert InvalidApprovals();
        }
    }

    function _get(uint256 id) private view returns (CascadeTypes.Commitment storage) {
        if (id == 0 || id > _count) revert UnknownCommitment(id);
        return _commitments[id];
    }

    function _claimAt(uint256 id, uint256 claimIdx) private view returns (CascadeTypes.Claim storage) {
        if (claimIdx >= _claims[id].length) revert UnknownClaim(claimIdx);
        return _claims[id][claimIdx];
    }
}
