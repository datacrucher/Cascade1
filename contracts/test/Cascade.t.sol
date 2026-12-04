// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {CascadeFixture} from "./utils/CascadeFixture.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";

contract CascadeTest is CascadeFixture {
    /// @notice The official scenario (§1): event → trigger → claim → approve → 500 payout → C's MATCH 250 in the same tx.
    function test_officialScenario_endToEnd() public {
        uint256 b1 = _createB1(500 * USDC);
        uint256 c1 = _createMatch(cMaint, C, b1, 250 * USDC);
        assertEq(usdc.balanceOf(address(engine)), 750 * USDC);

        // Critical release in Library A, signed by the attester, relayed by someone else.
        bytes32 eventId = _criticalReleaseA();
        assertEq(uint8(_state(b1)), uint8(T.State.TRIGGERED));
        assertEq(uint8(_state(c1)), uint8(T.State.ACTIVE));
        assertEq(engine.getCommitment(b1).cause, eventId);

        // Contributor claims with the migration PR.
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        assertEq(uint8(_state(b1)), uint8(T.State.CLAIMED));

        // Maintainer approves: B#1 pays 500 and C#1 reacts automatically, in ONE transaction.
        vm.recordLogs();
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(usdc.balanceOf(contributor), 750 * USDC, "contributor gets 500 + 250");
        assertEq(uint8(_state(b1)), uint8(T.State.EXECUTED));
        assertEq(uint8(_state(c1)), uint8(T.State.EXECUTED));
        assertEq(engine.executedRecipient(b1), contributor);
        assertEq(engine.executedRecipient(c1), contributor);
        assertEq(engine.getCommitment(c1).depth, 1);
        assertEq(usdc.balanceOf(address(engine)), 0);

        // Event order inside the single tx: Approved(b1) → Executed(b1,d0) → Triggered(c1,d1) → Executed(c1,d1)
        bytes32[] memory seq = _engineTopics(logs);
        assertEq(seq.length, 4);
        assertEq(seq[0], CommitmentEngine.ClaimApproved.selector);
        assertEq(seq[1], CommitmentEngine.CommitmentExecuted.selector);
        assertEq(seq[2], CommitmentEngine.CommitmentTriggered.selector);
        assertEq(seq[3], CommitmentEngine.CommitmentExecuted.selector);
        _assertEscrowConserved();
    }

    /// @notice A chain longer than MAX_DEPTH stops at depth 3; the rest stays ACTIVE and refundable.
    function test_depthLimit_respected() public {
        uint256 b1 = _createB1(100 * USDC); // depth 0
        uint256 m1 = _createMatch(cMaint, C, b1, 10 * USDC); // depth 1
        uint256 m2 = _createMatch(cMaint, C, m1, 10 * USDC); // depth 2
        uint256 m3 = _createMatch(cMaint, C, m2, 10 * USDC); // depth 3 (= MAX_DEPTH, no further dispatch)
        uint256 m4 = _createMatch(cMaint, C, m3, 10 * USDC); // never reached

        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);

        assertEq(uint8(_state(m1)), uint8(T.State.EXECUTED));
        assertEq(uint8(_state(m2)), uint8(T.State.EXECUTED));
        assertEq(uint8(_state(m3)), uint8(T.State.EXECUTED));
        assertEq(engine.getCommitment(m3).depth, T.MAX_DEPTH);
        assertEq(uint8(_state(m4)), uint8(T.State.ACTIVE), "beyond MAX_DEPTH must not fire");
        assertEq(usdc.balanceOf(contributor), 130 * USDC);

        vm.warp(block.timestamp + WEEK + 1);
        uint256 before = usdc.balanceOf(cMaint);
        vm.prank(cMaint);
        engine.refund(m4);
        assertEq(usdc.balanceOf(cMaint) - before, 10 * USDC);
        _assertEscrowConserved();
    }

    /// @notice A↔B cycle at commitment level: X waits for Y, Y waits for X. It can never start, and nothing loops.
    function test_cycle_AB_commitmentsSubscribedToEachOther_terminates() public {
        // ids are sequential: X = 1 subscribes to 2, Y = 2 subscribes to 1.
        uint256 x = _createMatch(aMaint, A, 2, 50 * USDC);
        uint256 y = _createMatch(bMaint, B, 1, 50 * USDC);
        assertEq(x, 1);
        assertEq(y, 2);

        // Unrelated activity: B#1 runs end-to-end; the cycle is untouched.
        uint256 b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        vm.prank(bMaint2);
        engine.approveClaim(b1, 0);

        assertEq(uint8(_state(x)), uint8(T.State.ACTIVE));
        assertEq(uint8(_state(y)), uint8(T.State.ACTIVE));
        assertEq(usdc.balanceOf(contributor), 100 * USDC);
        _assertEscrowConserved();
    }

    /// @notice A↔B cycle at project level: A and B depend on each other and keep reacting to each other's
    ///         executions (B1 → A1 → B2 → A2 → B3). The ping-pong is atomic and ends at MAX_DEPTH.
    function test_cycle_AB_projectsPingPong_terminatesAtMaxDepth() public {
        vm.prank(aMaint);
        registry.addDependency(A, B); // now A ↔ B
        uint256 b1 = _createB1(100 * USDC);
        uint256 a1 = _createMatch(aMaint, A, b1, 10 * USDC);
        uint256 b2 = _createMatch(bMaint, B, a1, 10 * USDC);
        uint256 a2 = _createMatch(aMaint, A, b2, 10 * USDC);
        uint256 b3 = _createMatch(bMaint, B, a2, 10 * USDC);

        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        uint256 gasBefore = gasleft();
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);
        uint256 gasUsed = gasBefore - gasleft();

        assertEq(uint8(_state(a1)), uint8(T.State.EXECUTED));
        assertEq(uint8(_state(b2)), uint8(T.State.EXECUTED));
        assertEq(uint8(_state(a2)), uint8(T.State.EXECUTED));
        assertEq(uint8(_state(b3)), uint8(T.State.ACTIVE));
        assertLt(gasUsed, 1_000_000, "bounded gas");
        _assertEscrowConserved();
    }

    /// @notice Re-delivered / repeated upstream events never re-trigger: non-ACTIVE subscribers are skipped.
    function test_repeatedEvent_doesNotRetrigger() public {
        uint256 b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);

        vm.recordLogs();
        _criticalReleaseA(); // new sourceId, same trigger key
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(_engineTopics(logs).length, 0, "no engine events on a repeated trigger");
        assertEq(uint8(_state(b1)), uint8(T.State.CLAIMED));
    }

    /// @notice Severity below minSeverity does not trigger; at/above does.
    function test_severityBelowMin_doesNotTrigger() public {
        uint256 b1 = _createB1(100 * USDC); // minSeverity HIGH
        _attest(A, T.EventType.CRITICAL_RELEASE, T.Severity.LOW);
        _attest(A, T.EventType.CRITICAL_RELEASE, T.Severity.MEDIUM);
        assertEq(uint8(_state(b1)), uint8(T.State.ACTIVE));
        _attest(A, T.EventType.CRITICAL_RELEASE, T.Severity.HIGH);
        assertEq(uint8(_state(b1)), uint8(T.State.TRIGGERED));
    }

    /// @notice Events for another project or event type don't match the trigger key.
    function test_otherProjectOrType_doesNotTrigger() public {
        uint256 b1 = _createB1(100 * USDC);
        _attest(B, T.EventType.CRITICAL_RELEASE, T.Severity.CRITICAL);
        _attest(A, T.EventType.BREAKING_RELEASE, T.Severity.CRITICAL);
        assertEq(uint8(_state(b1)), uint8(T.State.ACTIVE));
    }

    /// @notice Fan-out: several downstream commitments react to the same execution.
    function test_fanOut_multipleSubscribers() public {
        uint256 b1 = _createB1(500 * USDC);
        uint256 c1 = _createMatch(cMaint, C, b1, 250 * USDC);
        uint256 a1 = _createMatch(aMaint, A, b1, 100 * USDC);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);
        assertEq(uint8(_state(c1)), uint8(T.State.EXECUTED));
        assertEq(uint8(_state(a1)), uint8(T.State.EXECUTED));
        assertEq(usdc.balanceOf(contributor), 850 * USDC);
    }

    /// @notice An expired subscriber is skipped by the cascade and stays refundable.
    function test_expiredSubscriber_skippedInCascade() public {
        uint256 b1 = _createB1(100 * USDC);
        T.Condition memory cond = _autoCond();
        cond.deadline = uint64(block.timestamp) + 1 hours;
        vm.prank(cMaint);
        uint256 c1 = engine.createCommitment(C, _onExecuted(b1), cond, _act(T.ActionType.MATCH_CLAIMANT), 50 * USDC);

        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        vm.warp(block.timestamp + 2 hours);
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);

        assertEq(uint8(_state(c1)), uint8(T.State.ACTIVE));
        assertEq(uint8(engine.currentState(c1)), uint8(T.State.EXPIRED));
        assertEq(usdc.balanceOf(contributor), 100 * USDC);
    }

    /// @notice A claim-required commitment triggered by a cascade waits for its own claim, then continues the chain.
    function test_cascadeIntoClaimRequiredCommitment() public {
        uint256 b1 = _createB1(100 * USDC);
        vm.prank(cMaint);
        uint256 c1 = engine.createCommitment(
            C, _onExecuted(b1), _claimCond(T.Severity.LOW, 1), _act(T.ActionType.RELEASE_BOUNTY), 40 * USDC
        );
        uint256 m = _createMatch(aMaint, A, c1, 20 * USDC);

        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);
        assertEq(uint8(_state(c1)), uint8(T.State.TRIGGERED));
        assertEq(engine.getCommitment(c1).depth, 1);

        address other = makeAddr("other");
        vm.prank(other);
        engine.submitClaim(c1, "https://github.com/org/project-c/pull/7");
        vm.prank(cMaint);
        engine.approveClaim(c1, 0);
        assertEq(usdc.balanceOf(other), 60 * USDC, "40 bounty + 20 match");
        assertEq(engine.getCommitment(m).depth, 2);
    }

    function _engineTopics(Vm.Log[] memory logs) private view returns (bytes32[] memory out) {
        uint256 n;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(engine)) ++n;
        }
        out = new bytes32[](n);
        n = 0;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(engine)) out[n++] = logs[i].topics[0];
        }
    }
}
