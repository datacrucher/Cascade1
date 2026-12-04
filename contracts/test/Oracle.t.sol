// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CascadeFixture} from "./utils/CascadeFixture.sol";
import {EventOracle} from "../src/EventOracle.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract OracleTest is CascadeFixture {
    bytes32 internal constant SRC = keccak256("delivery-1");

    function _crit() internal view returns (EventOracle.EventAttestation memory) {
        return _attestation(A, uint8(T.EventType.CRITICAL_RELEASE), uint8(T.Severity.CRITICAL), SRC);
    }

    function test_attest_validSignature_emitsAndTriggers() public {
        uint256 b1 = _createB1(100 * USDC);
        EventOracle.EventAttestation memory a = _crit();
        bytes32 digest = oracle.hashAttestation(a);

        vm.expectEmit(address(oracle));
        emit EventOracle.EventAttested(digest, A, a.eventType, a.severity, a.evidenceURI);
        vm.prank(relayer);
        oracle.attest(a, _sigs1(_sign(attesterPk, a)));

        assertTrue(oracle.usedSourceId(SRC));
        assertEq(uint8(_state(b1)), uint8(T.State.TRIGGERED));
    }

    /// @notice The digest is standard EIP-712 with domain ("CascadeOracle", "1", chainId, oracle).
    function test_hashAttestation_matchesManualEip712() public view {
        EventOracle.EventAttestation memory a = _crit();
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("CascadeOracle"),
                keccak256("1"),
                block.chainid,
                address(oracle)
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "EventAttestation(uint256 projectId,uint8 eventType,uint8 severity,string version,string evidenceURI,bytes32 sourceId,uint64 timestamp)"
                ),
                a.projectId,
                a.eventType,
                a.severity,
                keccak256(bytes(a.version)),
                keccak256(bytes(a.evidenceURI)),
                a.sourceId,
                a.timestamp
            )
        );
        assertEq(oracle.domainSeparator(), domain);
        assertEq(oracle.hashAttestation(a), keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
    }

    function test_attest_replayedSourceId_reverts() public {
        EventOracle.EventAttestation memory a = _crit();
        bytes[] memory sigs = _sigs1(_sign(attesterPk, a));
        oracle.attest(a, sigs);

        vm.expectRevert(abi.encodeWithSelector(EventOracle.SourceIdUsed.selector, SRC));
        oracle.attest(a, sigs);

        // Same sourceId with different content (e.g. new timestamp) is also rejected.
        EventOracle.EventAttestation memory b = _crit();
        b.timestamp += 60;
        bytes[] memory sigsB = _sigs1(_sign(attesterPk, b));
        vm.expectRevert(abi.encodeWithSelector(EventOracle.SourceIdUsed.selector, SRC));
        oracle.attest(b, sigsB);
    }

    function test_attest_badSigner_reverts() public {
        uint256 roguePk = 0xBAD;
        EventOracle.EventAttestation memory a = _crit();
        bytes[] memory sigs = _sigs1(_sign(roguePk, a));
        vm.expectRevert(abi.encodeWithSelector(EventOracle.NotAttester.selector, vm.addr(roguePk)));
        oracle.attest(a, sigs);
    }

    function test_attest_tamperedPayload_reverts() public {
        EventOracle.EventAttestation memory a = _crit();
        bytes memory sig = _sign(attesterPk, a);
        a.severity = uint8(T.Severity.LOW); // signature no longer matches → recovers a different address
        vm.expectRevert();
        oracle.attest(a, _sigs1(sig));
        assertFalse(oracle.usedSourceId(SRC));
    }

    function test_attest_malformedSignature_reverts() public {
        EventOracle.EventAttestation memory a = _crit();
        vm.expectRevert(EventOracle.InvalidSignature.selector);
        oracle.attest(a, _sigs1(hex"1234"));
    }

    function test_attest_noSignatures_reverts() public {
        EventOracle.EventAttestation memory a = _crit();
        vm.expectRevert(abi.encodeWithSelector(EventOracle.NotEnoughSignatures.selector, 0, 1));
        oracle.attest(a, new bytes[](0));
    }

    function test_attest_belowThreshold_reverts() public {
        uint256 pk2 = 0xA77E58;
        vm.startPrank(owner);
        oracle.addAttester(vm.addr(pk2));
        oracle.setThreshold(2);
        vm.stopPrank();

        EventOracle.EventAttestation memory a = _crit();
        bytes[] memory sigs = _sigs1(_sign(attesterPk, a));
        vm.expectRevert(abi.encodeWithSelector(EventOracle.NotEnoughSignatures.selector, 1, 2));
        oracle.attest(a, sigs);
    }

    function test_attest_duplicateSigner_doesNotCountTwice() public {
        vm.startPrank(owner);
        oracle.addAttester(vm.addr(0xA77E58));
        oracle.setThreshold(2);
        vm.stopPrank();

        EventOracle.EventAttestation memory a = _crit();
        bytes memory s = _sign(attesterPk, a);
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = s;
        sigs[1] = s;
        vm.expectRevert(abi.encodeWithSelector(EventOracle.DuplicateSigner.selector, attester));
        oracle.attest(a, sigs);
    }

    function test_attest_twoOfThree_succeeds() public {
        uint256 pk2 = 0xA77E58;
        uint256 pk3 = 0xA77E59;
        vm.startPrank(owner);
        oracle.addAttester(vm.addr(pk2));
        oracle.addAttester(vm.addr(pk3));
        oracle.setThreshold(2);
        vm.stopPrank();

        uint256 b1 = _createB1(100 * USDC);
        EventOracle.EventAttestation memory a = _crit();
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = _sign(pk3, a);
        sigs[1] = _sign(attesterPk, a);
        oracle.attest(a, sigs);
        assertEq(uint8(_state(b1)), uint8(T.State.TRIGGERED));
    }

    function test_attest_invalidEventOrSeverity_reverts() public {
        EventOracle.EventAttestation memory a = _crit();
        bytes[] memory sigs;
        a.eventType = uint8(T.EventType.NONE);
        sigs = _sigs1(_sign(attesterPk, a));
        vm.expectRevert(EventOracle.InvalidEvent.selector);
        oracle.attest(a, sigs);

        a.eventType = 4;
        sigs = _sigs1(_sign(attesterPk, a));
        vm.expectRevert(EventOracle.InvalidEvent.selector);
        oracle.attest(a, sigs);

        a.eventType = uint8(T.EventType.CRITICAL_RELEASE);
        a.severity = 4;
        sigs = _sigs1(_sign(attesterPk, a));
        vm.expectRevert(EventOracle.InvalidEvent.selector);
        oracle.attest(a, sigs);
    }

    function test_attest_beforeEngineSet_reverts() public {
        address[] memory atts = _one(attester);
        EventOracle fresh = new EventOracle(owner, atts, 1);
        EventOracle.EventAttestation memory a = _crit();
        vm.expectRevert(EventOracle.EngineNotSet.selector);
        fresh.attest(a, new bytes[](0));
    }

    // ───────────────────────── admin ─────────────────────────

    function test_setEngine_onlyOnce_onlyOwner() public {
        vm.prank(owner);
        vm.expectRevert(EventOracle.EngineAlreadySet.selector);
        oracle.setEngine(address(1));

        EventOracle fresh = new EventOracle(owner, _one(attester), 1);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        fresh.setEngine(address(1));
        vm.prank(owner);
        vm.expectRevert(EventOracle.ZeroAddress.selector);
        fresh.setEngine(address(0));
    }

    function test_admin_attesterManagement() public {
        address a2 = makeAddr("att2");
        vm.startPrank(owner);
        oracle.addAttester(a2);
        assertEq(oracle.attesterCount(), 2);
        vm.expectRevert(EventOracle.AlreadyAttester.selector);
        oracle.addAttester(a2);
        vm.expectRevert(EventOracle.ZeroAddress.selector);
        oracle.addAttester(address(0));

        oracle.setThreshold(2);
        vm.expectRevert(EventOracle.InvalidThreshold.selector); // would drop below threshold
        oracle.removeAttester(a2);
        oracle.setThreshold(1);
        oracle.removeAttester(a2);
        assertFalse(oracle.isAttester(a2));
        vm.expectRevert(abi.encodeWithSelector(EventOracle.NotAttester.selector, a2));
        oracle.removeAttester(a2);

        vm.expectRevert(EventOracle.InvalidThreshold.selector);
        oracle.setThreshold(0);
        vm.expectRevert(EventOracle.InvalidThreshold.selector);
        oracle.setThreshold(2);
        vm.stopPrank();

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        oracle.addAttester(stranger);
    }

    function test_constructor_validatesThreshold() public {
        vm.expectRevert(EventOracle.InvalidThreshold.selector);
        new EventOracle(owner, _one(attester), 2);
        vm.expectRevert(EventOracle.InvalidThreshold.selector);
        new EventOracle(owner, new address[](0), 1);
    }
}
