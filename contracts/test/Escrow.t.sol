// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CascadeFixture} from "./utils/CascadeFixture.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {EventOracle} from "../src/EventOracle.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";

/// @notice Escrow conservation: engine balance == totalEscrowed == Σ escrow of live commitments, always.
contract EscrowFuzzTest is CascadeFixture {
    /// @dev Fuzzed amounts through every terminal path (execute / refund / reject→refund).
    function testFuzz_escrowConserved(uint96 bAmt, uint96 cAmt, uint96 xAmt, uint8 path) public {
        bAmt = uint96(bound(bAmt, 1, 5_000 * USDC));
        cAmt = uint96(bound(cAmt, 1, 5_000 * USDC));
        xAmt = uint96(bound(xAmt, 1, 5_000 * USDC));
        path = uint8(bound(path, 0, 3));

        uint256 b1 = _createB1(bAmt);
        uint256 c1 = _createMatch(cMaint, C, b1, cAmt);
        uint256 x = _createMatch(aMaint, A, 99, xAmt); // waits on a commitment that never runs
        _assertEscrowConserved();
        assertEq(engine.totalEscrowed(), uint256(bAmt) + cAmt + xAmt);

        if (path > 0) {
            _criticalReleaseA();
            _assertEscrowConserved();
        }
        if (path >= 2) {
            vm.prank(contributor);
            engine.submitClaim(b1, PR);
            _assertEscrowConserved();
        }
        if (path == 3) {
            vm.prank(bMaint);
            engine.approveClaim(b1, 0);
            _assertEscrowConserved();
            assertEq(usdc.balanceOf(contributor), uint256(bAmt) + cAmt);
            assertEq(engine.totalEscrowed(), xAmt);
        }
        if (path == 2) {
            vm.prank(bMaint);
            engine.rejectClaim(b1, 0);
            _assertEscrowConserved();
        }

        vm.warp(block.timestamp + WEEK + 1);
        if (path != 3) {
            vm.prank(bMaint);
            engine.refund(b1);
            vm.prank(cMaint);
            engine.refund(c1);
        }
        vm.prank(aMaint);
        engine.refund(x);
        _assertEscrowConserved();
        assertEq(engine.totalEscrowed(), 0);
        assertEq(usdc.balanceOf(address(engine)), 0);
    }
}

/// @notice Random sequences of create / attest / claim / approve / reject / refund / time-warp.
contract EscrowHandler is Test {
    CommitmentEngine internal engine;
    EventOracle internal oracle;
    uint256 internal attesterPk;
    address internal bMaint;
    address internal cMaint;
    address internal contributor;
    uint256 internal A;
    uint256 internal B;
    uint256 internal C;
    uint256 internal nonce;

    uint256 public executedCount;
    uint256 public refundedCount;

    constructor(
        CommitmentEngine engine_,
        EventOracle oracle_,
        uint256 attesterPk_,
        address bMaint_,
        address cMaint_,
        address contributor_,
        uint256[3] memory ids
    ) {
        engine = engine_;
        oracle = oracle_;
        attesterPk = attesterPk_;
        bMaint = bMaint_;
        cMaint = cMaint_;
        contributor = contributor_;
        (A, B, C) = (ids[0], ids[1], ids[2]);
    }

    function createBounty(uint256 amount, uint8 minSev) external {
        amount = bound(amount, 1, 1_000e6);
        T.Condition memory c = T.Condition({
            minSeverity: T.Severity(bound(minSev, 0, 3)),
            requiresClaim: true,
            approvalsRequired: 1,
            deadline: uint64(block.timestamp + 3 days)
        });
        T.Trigger memory t = T.Trigger({
            kind: T.TriggerKind.UPSTREAM_EVENT,
            projectId: A,
            eventType: T.EventType.CRITICAL_RELEASE,
            sourceCommitmentId: 0
        });
        vm.prank(bMaint);
        engine.createCommitment(B, t, c, T.Action({actionType: T.ActionType.RELEASE_BOUNTY, streamId: 0}), amount);
    }

    function createMatch(uint256 amount, uint256 sourceSeed) external {
        amount = bound(amount, 1, 1_000e6);
        uint256 source = bound(sourceSeed, 1, engine.commitmentCount() + 2);
        T.Trigger memory t = T.Trigger({
            kind: T.TriggerKind.COMMITMENT_EXECUTED,
            projectId: 0,
            eventType: T.EventType.NONE,
            sourceCommitmentId: source
        });
        T.Condition memory c = T.Condition({
            minSeverity: T.Severity.LOW,
            requiresClaim: false,
            approvalsRequired: 0,
            deadline: uint64(block.timestamp + 3 days)
        });
        vm.prank(cMaint);
        engine.createCommitment(C, t, c, T.Action({actionType: T.ActionType.MATCH_CLAIMANT, streamId: 0}), amount);
    }

    function attest(uint8 sev) external {
        EventOracle.EventAttestation memory a = EventOracle.EventAttestation({
            projectId: A,
            eventType: uint8(T.EventType.CRITICAL_RELEASE),
            severity: uint8(bound(sev, 0, 3)),
            version: "v",
            evidenceURI: "simulated://handler",
            sourceId: keccak256(abi.encode("handler", ++nonce)),
            timestamp: uint64(block.timestamp)
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(attesterPk, oracle.hashAttestation(a));
        bytes[] memory sigs = new bytes[](1);
        sigs[0] = abi.encodePacked(r, s, v);
        oracle.attest(a, sigs);
    }

    function claim(uint256 idSeed) external {
        uint256 id = _pick(idSeed);
        if (id == 0) return;
        vm.prank(contributor);
        engine.submitClaim(id, "https://github.com/org/project-b/pull/1");
    }

    function approve(uint256 idSeed, uint256 claimSeed) external {
        uint256 id = _pick(idSeed);
        if (id == 0) return;
        uint256 n = engine.getClaims(id).length;
        if (n == 0) return;
        vm.prank(bMaint);
        engine.approveClaim(id, claimSeed % n);
        if (engine.getCommitment(id).state == T.State.EXECUTED) ++executedCount;
    }

    function reject(uint256 idSeed, uint256 claimSeed) external {
        uint256 id = _pick(idSeed);
        if (id == 0) return;
        uint256 n = engine.getClaims(id).length;
        if (n == 0) return;
        vm.prank(bMaint);
        engine.rejectClaim(id, claimSeed % n);
    }

    function refund(uint256 idSeed) external {
        uint256 id = _pick(idSeed);
        if (id == 0) return;
        vm.prank(engine.getCommitment(id).funder);
        engine.refund(id);
        ++refundedCount;
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 2 days));
    }

    function _pick(uint256 seed) private view returns (uint256) {
        uint256 n = engine.commitmentCount();
        return n == 0 ? 0 : (seed % n) + 1;
    }
}

contract EscrowInvariantTest is CascadeFixture {
    EscrowHandler internal handler;

    function setUp() public override {
        super.setUp();
        _fund(bMaint, 100_000 * USDC);
        _fund(cMaint, 100_000 * USDC);
        handler = new EscrowHandler(engine, oracle, attesterPk, bMaint, cMaint, contributor, [A, B, C]);
        targetContract(address(handler));
    }

    function invariant_escrowConserved() public view {
        _assertEscrowConserved();
    }

    function invariant_noValueCreatedOrLost() public view {
        // Everything ever minted is somewhere: actors, contributor, or the engine.
        uint256 supply = usdc.totalSupply();
        uint256 held = usdc.balanceOf(address(engine)) + usdc.balanceOf(contributor) + usdc.balanceOf(aMaint)
            + usdc.balanceOf(bMaint) + usdc.balanceOf(bMaint2) + usdc.balanceOf(cMaint);
        assertEq(held, supply);
    }
}
