// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockUSDC} from "../../src/MockUSDC.sol";
import {ProjectRegistry} from "../../src/ProjectRegistry.sol";
import {EventOracle} from "../../src/EventOracle.sol";
import {CommitmentEngine} from "../../src/CommitmentEngine.sol";
import {CascadeTypes as T} from "../../src/CascadeTypes.sol";
import {IProjectRegistry} from "../../src/interfaces/IProjectRegistry.sol";

/// @notice Deploys the full system and seeds the official ecosystem: Library A → Project B, Project C.
abstract contract CascadeFixture is Test {
    MockUSDC internal usdc;
    ProjectRegistry internal registry;
    EventOracle internal oracle;
    CommitmentEngine internal engine;

    uint256 internal attesterPk = 0xA77E57;
    address internal attester;
    address internal owner = makeAddr("owner");
    address internal relayer = makeAddr("relayer");
    address internal aMaint = makeAddr("aMaint");
    address internal bMaint = makeAddr("bMaint");
    address internal bMaint2 = makeAddr("bMaint2");
    address internal cMaint = makeAddr("cMaint");
    address internal contributor = makeAddr("contributor");
    address internal stranger = makeAddr("stranger");

    uint256 internal A;
    uint256 internal B;
    uint256 internal C;

    uint256 internal constant USDC = 1e6;
    uint64 internal constant WEEK = 7 days;
    string internal constant PR = "https://github.com/org/project-b/pull/42";

    uint256 private _sourceNonce;

    function setUp() public virtual {
        vm.warp(1_750_000_000);
        attester = vm.addr(attesterPk);

        usdc = new MockUSDC();
        registry = new ProjectRegistry();
        address[] memory attesters = new address[](1);
        attesters[0] = attester;
        oracle = new EventOracle(owner, attesters, 1);
        engine = new CommitmentEngine(usdc, IProjectRegistry(address(registry)), address(oracle));
        vm.prank(owner);
        oracle.setEngine(address(engine));

        A = registry.registerProject("Library A", "https://github.com/org/library-a", _one(aMaint), 1);
        B = registry.registerProject("Project B", "https://github.com/org/project-b", _two(bMaint, bMaint2), 1);
        C = registry.registerProject("Project C", "https://github.com/org/project-c", _one(cMaint), 1);
        vm.prank(bMaint);
        registry.addDependency(B, A);
        vm.prank(cMaint);
        registry.addDependency(C, A);

        _fund(bMaint, 10_000 * USDC);
        _fund(bMaint2, 10_000 * USDC);
        _fund(cMaint, 10_000 * USDC);
        _fund(aMaint, 10_000 * USDC);
    }

    // ───────────────────────── builders ─────────────────────────

    function _upstream(uint256 projectId, T.EventType et) internal pure returns (T.Trigger memory) {
        return
            T.Trigger({kind: T.TriggerKind.UPSTREAM_EVENT, projectId: projectId, eventType: et, sourceCommitmentId: 0});
    }

    function _onExecuted(uint256 sourceId) internal pure returns (T.Trigger memory) {
        return T.Trigger({
            kind: T.TriggerKind.COMMITMENT_EXECUTED,
            projectId: 0,
            eventType: T.EventType.NONE,
            sourceCommitmentId: sourceId
        });
    }

    function _claimCond(T.Severity minSev, uint8 approvals) internal view returns (T.Condition memory) {
        return T.Condition({
            minSeverity: minSev,
            requiresClaim: true,
            approvalsRequired: approvals,
            deadline: uint64(block.timestamp) + WEEK
        });
    }

    function _autoCond() internal view returns (T.Condition memory) {
        return T.Condition({
            minSeverity: T.Severity.LOW,
            requiresClaim: false,
            approvalsRequired: 0,
            deadline: uint64(block.timestamp) + WEEK
        });
    }

    function _act(T.ActionType at) internal pure returns (T.Action memory) {
        return T.Action({actionType: at, streamId: 0});
    }

    /// @dev B#1: WHEN A CRITICAL_RELEASE, minSeverity HIGH, claim, 1 approval, +7d → RELEASE_BOUNTY `amount`.
    function _createB1(uint256 amount) internal returns (uint256) {
        vm.prank(bMaint);
        return engine.createCommitment(
            B,
            _upstream(A, T.EventType.CRITICAL_RELEASE),
            _claimCond(T.Severity.HIGH, 1),
            _act(T.ActionType.RELEASE_BOUNTY),
            amount
        );
    }

    /// @dev MATCH_CLAIMANT commitment owned by `project` (maintained by `maint`) reacting to `sourceId` executing.
    function _createMatch(address maint, uint256 project, uint256 sourceId, uint256 amount) internal returns (uint256) {
        vm.prank(maint);
        return
            engine.createCommitment(
                project, _onExecuted(sourceId), _autoCond(), _act(T.ActionType.MATCH_CLAIMANT), amount
            );
    }

    // ───────────────────────── oracle helpers ─────────────────────────

    function _attestation(uint256 projectId, uint8 eventType, uint8 severity, bytes32 sourceId)
        internal
        view
        returns (EventOracle.EventAttestation memory)
    {
        return EventOracle.EventAttestation({
            projectId: projectId,
            eventType: eventType,
            severity: severity,
            version: "v2.0.0-critical",
            evidenceURI: "https://github.com/org/library-a/releases/tag/v2.0.0-critical",
            sourceId: sourceId,
            timestamp: uint64(block.timestamp)
        });
    }

    function _sign(uint256 pk, EventOracle.EventAttestation memory a) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, oracle.hashAttestation(a));
        return abi.encodePacked(r, s, v);
    }

    function _sigs1(bytes memory s0) internal pure returns (bytes[] memory sigs) {
        sigs = new bytes[](1);
        sigs[0] = s0;
    }

    /// @dev Signs with the fixture attester and relays through the real oracle path.
    function _attest(uint256 projectId, T.EventType et, T.Severity sev) internal returns (bytes32 eventId) {
        EventOracle.EventAttestation memory a =
            _attestation(projectId, uint8(et), uint8(sev), keccak256(abi.encode("delivery", ++_sourceNonce)));
        eventId = oracle.hashAttestation(a);
        vm.prank(relayer);
        oracle.attest(a, _sigs1(_sign(attesterPk, a)));
    }

    function _criticalReleaseA() internal returns (bytes32) {
        return _attest(A, T.EventType.CRITICAL_RELEASE, T.Severity.CRITICAL);
    }

    // ───────────────────────── misc ─────────────────────────

    function _fund(address who, uint256 amount) internal {
        usdc.mint(who, amount);
        vm.prank(who);
        usdc.approve(address(engine), type(uint256).max);
    }

    function _state(uint256 id) internal view returns (T.State) {
        return engine.getCommitment(id).state;
    }

    function _one(address a) internal pure returns (address[] memory arr) {
        arr = new address[](1);
        arr[0] = a;
    }

    function _two(address a, address b) internal pure returns (address[] memory arr) {
        arr = new address[](2);
        arr[0] = a;
        arr[1] = b;
    }

    function _assertEscrowConserved() internal view {
        assertEq(usdc.balanceOf(address(engine)), engine.totalEscrowed(), "engine balance != totalEscrowed");
        uint256 live;
        uint256 n = engine.commitmentCount();
        for (uint256 id = 1; id <= n; ++id) {
            T.Commitment memory c = engine.getCommitment(id);
            if (c.state != T.State.EXECUTED && c.state != T.State.REFUNDED) live += c.amount;
        }
        assertEq(live, engine.totalEscrowed(), "sum(live escrows) != totalEscrowed");
    }
}
