// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EventOracle} from "../src/EventOracle.sol";
import {ICommitmentEngine} from "../src/interfaces/ICommitmentEngine.sol";

contract NoopEngine is ICommitmentEngine {
    bytes32 public lastEventId;

    function onEvent(bytes32 eventId, uint256, uint8, uint8) external {
        lastEventId = eventId;
    }
}

/// @notice Cross-language check: the digest + signature produced by the TypeScript adapter (shared/src/eip712.ts,
///         viem signTypedData) for a fixed attestation are exactly what EventOracle computes and accepts.
///         The same constants are asserted in adapter/test/signer.test.ts. If either side changes, both fail.
contract GoldenVectorTest is Test {
    // Oracle address on a fresh Anvil (deployer nonce 2) and Anvil key #1 as attester.
    address internal constant ORACLE = 0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0;
    address internal constant ATTESTER = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    bytes32 internal constant GOLDEN_DIGEST = 0xa5af7b9cbc2be7fa6c231995ea4f3218eeca35eec8cc669b60de1db4419176bc;
    bytes internal constant GOLDEN_SIG =
        hex"828f4d7636b50040cec2624bb6d595275837eadb752b44037b83a306e3a73e1f089198aa72457357172098403fcd3169df56cc6d4ee192160acde131cce4d3af1c";

    function _golden() internal pure returns (EventOracle.EventAttestation memory) {
        return EventOracle.EventAttestation({
            projectId: 1,
            eventType: 1,
            severity: 3,
            version: "v2.0.0-critical",
            evidenceURI: "https://github.com/cascade-demo/library-a/releases/tag/v2.0.0-critical",
            sourceId: keccak256("golden-delivery-0001"),
            timestamp: 1750000000
        });
    }

    function test_typescriptDigestAndSignature_acceptedOnChain() public {
        vm.chainId(31337);
        address[] memory attesters = new address[](1);
        attesters[0] = ATTESTER;
        deployCodeTo("EventOracle.sol:EventOracle", abi.encode(address(this), attesters, uint256(1)), ORACLE);
        EventOracle oracle = EventOracle(ORACLE);
        NoopEngine engine = new NoopEngine();
        oracle.setEngine(address(engine));

        EventOracle.EventAttestation memory a = _golden();
        assertEq(oracle.hashAttestation(a), GOLDEN_DIGEST, "digest differs from TypeScript");

        bytes[] memory sigs = new bytes[](1);
        sigs[0] = GOLDEN_SIG;
        oracle.attest(a, sigs); // reverts unless the TS signature recovers to the registered attester
        assertEq(engine.lastEventId(), GOLDEN_DIGEST);
        assertTrue(oracle.usedSourceId(a.sourceId));
    }
}
