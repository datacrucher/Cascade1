// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CascadeFixture} from "./utils/CascadeFixture.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IProjectRegistry} from "../src/interfaces/IProjectRegistry.sol";

contract EngineTest is CascadeFixture {
    // ───────────────────────── create ─────────────────────────

    function test_create_storesCommitmentAndPullsEscrow() public {
        uint256 before = usdc.balanceOf(bMaint);
        bytes32 key = engine.upstreamKey(A, uint8(T.EventType.CRITICAL_RELEASE));
        vm.expectEmit(address(engine));
        emit CommitmentEngine.CommitmentCreated(1, B, key, 500 * USDC);
        uint256 id = _createB1(500 * USDC);

        assertEq(id, 1);
        assertEq(engine.commitmentCount(), 1);
        assertEq(before - usdc.balanceOf(bMaint), 500 * USDC);
        assertEq(engine.totalEscrowed(), 500 * USDC);

        T.Commitment memory c = engine.getCommitment(id);
        assertEq(c.ownerProject, B);
        assertEq(c.funder, bMaint);
        assertEq(c.amount, 500 * USDC);
        assertEq(c.triggerKey, key);
        assertEq(uint8(c.state), uint8(T.State.ACTIVE));
        assertEq(uint8(c.condition.minSeverity), uint8(T.Severity.HIGH));
        assertTrue(c.condition.requiresClaim);
        assertEq(engine.getSubscribers(key)[0], id);
    }

    function test_triggerKeys_matchSpecEncoding() public view {
        assertEq(engine.upstreamKey(A, 1), keccak256(abi.encode(uint8(0), A, uint8(1))));
        assertEq(engine.executedKey(7), keccak256(abi.encode(uint8(1), uint256(7))));
    }

    function test_create_revertsForNonMaintainer() public {
        vm.prank(cMaint); // maintains C, not B
        vm.expectRevert(CommitmentEngine.NotMaintainer.selector);
        engine.createCommitment(
            B,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, 1),
            _act(T.ActionType.RELEASE_BOUNTY),
            1
        );
    }

    function test_create_revertsOnZeroAmount() public {
        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.ZeroAmount.selector);
        engine.createCommitment(
            B,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, 1),
            _act(T.ActionType.RELEASE_BOUNTY),
            0
        );
    }

    function test_create_revertsOnPastDeadline() public {
        T.Condition memory c = _claimCond(T.Severity.HIGH, 1);
        c.deadline = uint64(block.timestamp);
        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.InvalidDeadline.selector);
        engine.createCommitment(B, _upstream(A, T.EventType.CRITICAL_RELEASE), c, _act(T.ActionType.RELEASE_BOUNTY), 1);
    }

    function test_create_revertsOnInvalidTriggers() public {
        T.Condition memory c = _claimCond(T.Severity.HIGH, 1);
        T.Action memory a = _act(T.ActionType.RELEASE_BOUNTY);
        vm.startPrank(bMaint);
        vm.expectRevert(CommitmentEngine.InvalidTrigger.selector);
        engine.createCommitment(B, _upstream(0, T.EventType.CRITICAL_RELEASE), c, a, 1);
        vm.expectRevert(CommitmentEngine.InvalidTrigger.selector);
        engine.createCommitment(B, _upstream(99, T.EventType.CRITICAL_RELEASE), c, a, 1);
        vm.expectRevert(CommitmentEngine.InvalidTrigger.selector);
        engine.createCommitment(B, _upstream(A, T.EventType.NONE), c, a, 1);
        vm.expectRevert(CommitmentEngine.InvalidTrigger.selector);
        engine.createCommitment(B, _onExecuted(0), c, a, 1);
        vm.stopPrank();
    }

    function test_create_revertsOnInvalidRules() public {
        vm.startPrank(bMaint);
        // RELEASE_BOUNTY without a claim: nobody to pay.
        vm.expectRevert(CommitmentEngine.InvalidRule.selector);
        engine.createCommitment(
            B, _upstream(A, T.EventType.CRITICAL_RELEASE), _autoCond(), _act(T.ActionType.RELEASE_BOUNTY), 1
        );
        // MATCH_CLAIMANT on an upstream event: no source recipient.
        vm.expectRevert(CommitmentEngine.InvalidRule.selector);
        engine.createCommitment(
            B, _upstream(A, T.EventType.CRITICAL_RELEASE), _autoCond(), _act(T.ActionType.MATCH_CLAIMANT), 1
        );
        // MATCH_CLAIMANT with a claim.
        vm.expectRevert(CommitmentEngine.InvalidRule.selector);
        engine.createCommitment(B, _onExecuted(1), _claimCond(T.Severity.LOW, 1), _act(T.ActionType.MATCH_CLAIMANT), 1);
        vm.stopPrank();
    }

    function test_create_revertsOnP1Actions() public {
        T.ActionType[3] memory p1 = [T.ActionType.PAUSE_STREAM, T.ActionType.RESUME_STREAM, T.ActionType.ARM_BOUNTY];
        for (uint256 i; i < p1.length; ++i) {
            vm.prank(bMaint);
            vm.expectRevert(CommitmentEngine.UnsupportedAction.selector);
            engine.createCommitment(B, _onExecuted(1), _autoCond(), _act(p1[i]), 1);
        }
    }

    function test_create_revertsOnApprovalsOutOfRange() public {
        vm.startPrank(bMaint);
        vm.expectRevert(CommitmentEngine.InvalidApprovals.selector); // below project threshold (1)
        engine.createCommitment(
            B,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, 0),
            _act(T.ActionType.RELEASE_BOUNTY),
            1
        );
        vm.expectRevert(CommitmentEngine.InvalidApprovals.selector); // above maintainer count (2)
        engine.createCommitment(
            B,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, 3),
            _act(T.ActionType.RELEASE_BOUNTY),
            1
        );
        vm.stopPrank();
    }

    function test_create_revertsPastMaxSubscribers() public {
        for (uint256 i; i < T.MAX_SUBSCRIBERS; ++i) {
            _createB1(1);
        }
        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.TooManySubscribers.selector);
        engine.createCommitment(
            B,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, 1),
            _act(T.ActionType.RELEASE_BOUNTY),
            1
        );
    }

    function test_create_revertsWithoutAllowance() public {
        address poor = makeAddr("poorMaint");
        uint256 p = registry.registerProject("Poor", "https://github.com/org/poor", _one(poor), 1);
        vm.prank(poor);
        vm.expectRevert(); // ERC20InsufficientAllowance
        engine.createCommitment(
            p,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, 1),
            _act(T.ActionType.RELEASE_BOUNTY),
            1
        );
    }

    function test_constructor_rejectsZeroAddresses() public {
        vm.expectRevert(CommitmentEngine.ZeroAddress.selector);
        new CommitmentEngine(IERC20(address(0)), IProjectRegistry(address(registry)), address(oracle));
        vm.expectRevert(CommitmentEngine.ZeroAddress.selector);
        new CommitmentEngine(usdc, IProjectRegistry(address(0)), address(oracle));
        vm.expectRevert(CommitmentEngine.ZeroAddress.selector);
        new CommitmentEngine(usdc, IProjectRegistry(address(registry)), address(0));
    }

    // ───────────────────────── trigger ─────────────────────────

    function test_onEvent_onlyOracle() public {
        vm.prank(stranger);
        vm.expectRevert(CommitmentEngine.NotOracle.selector);
        engine.onEvent(bytes32(0), A, 1, 3);
    }

    function test_trigger_recordsCauseAndDepth() public {
        uint256 b1 = _createB1(100 * USDC);
        bytes32 eventId = _criticalReleaseA();
        T.Commitment memory c = engine.getCommitment(b1);
        assertEq(c.cause, eventId);
        assertEq(c.depth, 0);
        assertEq(c.triggeredAt, block.timestamp);
    }

    // ───────────────────────── claims ─────────────────────────

    function test_submitClaim_revertsWhenNotTriggered() public {
        uint256 b1 = _createB1(100 * USDC);
        vm.prank(contributor);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidState.selector, T.State.ACTIVE));
        engine.submitClaim(b1, PR);
    }

    function test_submitClaim_revertsOnEmptyPrAndUnknownId() public {
        uint256 b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.startPrank(contributor);
        vm.expectRevert(CommitmentEngine.EmptyPrUrl.selector);
        engine.submitClaim(b1, "");
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownCommitment.selector, 99));
        engine.submitClaim(99, PR);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownCommitment.selector, 0));
        engine.submitClaim(0, PR);
        vm.stopPrank();
    }

    function test_submitClaim_recordsClaim() public {
        uint256 b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.expectEmit(address(engine));
        emit CommitmentEngine.ClaimSubmitted(b1, 0, contributor, PR);
        vm.prank(contributor);
        engine.submitClaim(b1, PR);

        T.Claim[] memory cl = engine.getClaims(b1);
        assertEq(cl.length, 1);
        assertEq(cl[0].claimant, contributor);
        assertEq(cl[0].prUrl, PR);
        assertEq(uint8(cl[0].status), uint8(T.ClaimStatus.PENDING));
        assertEq(engine.getCommitment(b1).pendingClaims, 1);
    }

    function test_approve_revertsForNonMaintainer() public {
        uint256 b1 = _triggeredAndClaimed();
        vm.prank(stranger);
        vm.expectRevert(CommitmentEngine.NotMaintainer.selector);
        engine.approveClaim(b1, 0);
        vm.prank(cMaint); // maintainer of another project
        vm.expectRevert(CommitmentEngine.NotMaintainer.selector);
        engine.approveClaim(b1, 0);
    }

    function test_approve_sameMaintainerCannotApproveTwice() public {
        uint256 b1 = _createB1WithApprovals(2);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);

        vm.prank(bMaint);
        engine.approveClaim(b1, 0);
        assertEq(uint8(_state(b1)), uint8(T.State.CLAIMED), "1 of 2: not executed yet");
        assertTrue(engine.hasApproved(b1, 0, bMaint));

        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.AlreadyApproved.selector);
        engine.approveClaim(b1, 0);

        vm.prank(bMaint2);
        engine.approveClaim(b1, 0);
        assertEq(uint8(_state(b1)), uint8(T.State.EXECUTED), "2 of 2 executes");
        assertEq(usdc.balanceOf(contributor), 100 * USDC);
        assertEq(engine.getClaims(b1)[0].approvals, 2);
    }

    function test_approve_claimantCannotApproveOwnClaim() public {
        uint256 b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.prank(bMaint);
        engine.submitClaim(b1, PR);
        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.SelfApproval.selector);
        engine.approveClaim(b1, 0);
    }

    function test_approve_revertsWhenNotClaimedOrUnknownClaim() public {
        uint256 b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.prank(bMaint);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidState.selector, T.State.TRIGGERED));
        engine.approveClaim(b1, 0);

        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        vm.prank(bMaint);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownClaim.selector, 5));
        engine.approveClaim(b1, 5);
    }

    function test_approve_afterExecution_reverts() public {
        uint256 b1 = _triggeredAndClaimed();
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);
        vm.prank(bMaint2);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidState.selector, T.State.EXECUTED));
        engine.approveClaim(b1, 0);
    }

    function test_reject_returnsToTriggered_thenNewClaimCanWin() public {
        uint256 b1 = _triggeredAndClaimed();
        vm.expectEmit(address(engine));
        emit CommitmentEngine.ClaimRejected(b1, 0, bMaint);
        vm.prank(bMaint);
        engine.rejectClaim(b1, 0);
        assertEq(uint8(_state(b1)), uint8(T.State.TRIGGERED));
        assertEq(uint8(engine.getClaims(b1)[0].status), uint8(T.ClaimStatus.REJECTED));

        vm.prank(bMaint);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidState.selector, T.State.TRIGGERED));
        engine.rejectClaim(b1, 0);

        address other = makeAddr("other");
        vm.prank(other);
        engine.submitClaim(b1, "https://github.com/org/project-b/pull/43");
        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.ClaimNotPending.selector);
        engine.approveClaim(b1, 0); // rejected claim can't be approved
        vm.prank(bMaint);
        engine.approveClaim(b1, 1);
        assertEq(usdc.balanceOf(other), 100 * USDC);
        assertEq(usdc.balanceOf(contributor), 0);
    }

    function test_reject_oneOfTwoPendingKeepsClaimed() public {
        uint256 b1 = _triggeredAndClaimed();
        vm.prank(makeAddr("other"));
        engine.submitClaim(b1, "https://github.com/org/project-b/pull/43");
        vm.prank(bMaint);
        engine.rejectClaim(b1, 1);
        assertEq(uint8(_state(b1)), uint8(T.State.CLAIMED));
        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.ClaimNotPending.selector);
        engine.rejectClaim(b1, 1);
    }

    function test_reject_revertsForNonMaintainer() public {
        uint256 b1 = _triggeredAndClaimed();
        vm.prank(stranger);
        vm.expectRevert(CommitmentEngine.NotMaintainer.selector);
        engine.rejectClaim(b1, 0);
    }

    function test_submitClaim_onAutoCommitment_reverts() public {
        // An auto (MATCH) commitment executes immediately, so it can never be claimed.
        uint256 b1 = _triggeredAndClaimed();
        uint256 c1 = _createMatch(cMaint, C, b1, 10 * USDC);
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);
        vm.prank(contributor);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidState.selector, T.State.EXECUTED));
        engine.submitClaim(c1, PR);
    }

    function test_getClaims_unknownId_reverts() public {
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownCommitment.selector, 1));
        engine.getClaims(1);
    }

    function test_currentState_reportsLiveStates() public {
        uint256 b1 = _createB1(100 * USDC);
        assertEq(uint8(engine.currentState(b1)), uint8(T.State.ACTIVE));
        _criticalReleaseA();
        assertEq(uint8(engine.currentState(b1)), uint8(T.State.TRIGGERED));
        vm.warp(block.timestamp + WEEK + 1);
        assertEq(uint8(engine.currentState(b1)), uint8(T.State.EXPIRED));
    }

    // ───────────────────────── helpers ─────────────────────────

    function _triggeredAndClaimed() internal returns (uint256 b1) {
        b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
    }

    function _createB1WithApprovals(uint8 approvals) internal returns (uint256) {
        vm.prank(bMaint);
        return engine.createCommitment(
            B,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, approvals),
            _act(T.ActionType.RELEASE_BOUNTY),
            100 * USDC
        );
    }
}
