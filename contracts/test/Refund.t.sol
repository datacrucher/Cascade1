// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CascadeFixture} from "./utils/CascadeFixture.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";

contract RefundTest is CascadeFixture {
    function test_refund_beforeDeadline_reverts() public {
        uint256 b1 = _createB1(100 * USDC);
        vm.warp(block.timestamp + WEEK); // exactly at the deadline is still "before"
        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.DeadlineNotPassed.selector);
        engine.refund(b1);
    }

    function test_refund_afterDeadline_fromActive() public {
        uint256 b1 = _createB1(100 * USDC);
        uint256 before = usdc.balanceOf(bMaint);
        vm.warp(block.timestamp + WEEK + 1);

        vm.expectEmit(address(engine));
        emit CommitmentEngine.CommitmentRefunded(b1, 100 * USDC);
        vm.prank(bMaint);
        engine.refund(b1);

        assertEq(usdc.balanceOf(bMaint) - before, 100 * USDC);
        assertEq(uint8(_state(b1)), uint8(T.State.REFUNDED));
        assertEq(uint8(engine.currentState(b1)), uint8(T.State.REFUNDED));
        _assertEscrowConserved();
    }

    function test_refund_afterDeadline_fromTriggeredAndClaimed() public {
        uint256 b1 = _createB1(100 * USDC);
        uint256 b2 = _createB1(200 * USDC);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b2, PR);
        assertEq(uint8(_state(b1)), uint8(T.State.TRIGGERED));
        assertEq(uint8(_state(b2)), uint8(T.State.CLAIMED));

        vm.warp(block.timestamp + WEEK + 1);
        vm.startPrank(bMaint);
        engine.refund(b1);
        engine.refund(b2);
        vm.stopPrank();
        assertEq(engine.totalEscrowed(), 0);
        _assertEscrowConserved();
    }

    function test_refund_onlyFunder() public {
        uint256 b1 = _createB1(100 * USDC);
        vm.warp(block.timestamp + WEEK + 1);
        vm.prank(bMaint2); // even a co-maintainer isn't the funder
        vm.expectRevert(CommitmentEngine.NotFunder.selector);
        engine.refund(b1);
    }

    function test_refund_executed_reverts() public {
        uint256 b1 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b1, PR);
        vm.prank(bMaint);
        engine.approveClaim(b1, 0);

        vm.warp(block.timestamp + WEEK + 1);
        vm.prank(bMaint);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidState.selector, T.State.EXECUTED));
        engine.refund(b1);
    }

    function test_refund_double_reverts() public {
        uint256 b1 = _createB1(100 * USDC);
        vm.warp(block.timestamp + WEEK + 1);
        vm.startPrank(bMaint);
        engine.refund(b1);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidState.selector, T.State.REFUNDED));
        engine.refund(b1);
        vm.stopPrank();
    }

    function test_afterDeadline_noTriggerClaimOrApprove() public {
        uint256 b1 = _createB1(100 * USDC);
        uint256 b2 = _createB1(100 * USDC);
        _criticalReleaseA();
        vm.prank(contributor);
        engine.submitClaim(b2, PR);
        vm.warp(block.timestamp + WEEK + 1);

        vm.prank(contributor);
        vm.expectRevert(CommitmentEngine.DeadlinePassed.selector);
        engine.submitClaim(b1, PR);

        vm.prank(bMaint);
        vm.expectRevert(CommitmentEngine.DeadlinePassed.selector);
        engine.approveClaim(b2, 0);

        // A fresh commitment created later still triggers; the stale ones report EXPIRED.
        uint256 b3 = _createB1(100 * USDC);
        _criticalReleaseA();
        assertEq(uint8(_state(b3)), uint8(T.State.TRIGGERED));
        assertEq(uint8(engine.currentState(b1)), uint8(T.State.EXPIRED));
        assertEq(uint8(engine.currentState(b2)), uint8(T.State.EXPIRED));
    }

    function test_expiredActive_notTriggeredByLateEvent() public {
        uint256 b1 = _createB1(100 * USDC);
        vm.warp(block.timestamp + WEEK + 1);
        _criticalReleaseA();
        assertEq(uint8(_state(b1)), uint8(T.State.ACTIVE));
        assertEq(uint8(engine.currentState(b1)), uint8(T.State.EXPIRED));
    }
}
