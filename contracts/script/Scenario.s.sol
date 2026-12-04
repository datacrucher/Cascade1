// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {CascadeScript} from "./CascadeScript.sol";
import {EventOracle} from "../src/EventOracle.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";

/// @notice The whole official story on a seeded deployment, through the real contracts and a locally signed
///         EIP-712 attestation (attester key signs, relayer key submits). The offline backup demo.
///         Run after Deploy + Seed: `pnpm deploy:local && pnpm seed && pnpm scenario`.
contract Scenario is CascadeScript {
    Deployment internal d;
    SeedInfo internal s;
    address internal contributor;
    address internal bMaint;
    address internal cMaint;

    function run() external {
        d = _loadDeployment();
        s = _loadSeed();

        uint256 attesterPk = _key("ATTESTER_PRIVATE_KEY", ANVIL_1);
        uint256 relayerPk = _key("RELAYER_PRIVATE_KEY", ANVIL_2);
        uint256 bPk = _key("B_MAINTAINER_PRIVATE_KEY", ANVIL_3);
        uint256 contributorPk = _key("CONTRIBUTOR_PRIVATE_KEY", ANVIL_4);
        contributor = vm.addr(contributorPk);
        bMaint = vm.addr(bPk);
        cMaint = vm.addr(_key("C_MAINTAINER_PRIVATE_KEY", ANVIL_5));
        require(attesterPk != relayerPk, "attester and relayer keys must differ");
        require(d.oracle.isAttester(vm.addr(attesterPk)), "ATTESTER_PRIVATE_KEY is not a registered attester");

        console2.log("=====================================================");
        console2.log(" CASCADE: official scenario on chain", block.chainid);
        console2.log("=====================================================");

        // Step 0: B#1 (if it was not pre-seeded, B's maintainer creates it now).
        if (!s.b1Created) {
            require(d.engine.commitmentCount() + 1 == s.b1, "B#1 id slot already taken: redeploy + seed");
            (T.Trigger memory t, T.Condition memory c, T.Action memory a) = _b1Args(s.libraryA);
            vm.startBroadcast(bPk);
            d.usdc.approve(address(d.engine), 500 * USDC);
            d.engine.createCommitment(s.projectB, t, c, a, 500 * USDC);
            vm.stopBroadcast();
            console2.log("[0] Project B created B#1 and escrowed 500 USDC");
        }
        require(d.engine.getCommitment(s.c1).trigger.sourceCommitmentId == s.b1, "C#1 does not watch B#1");
        require(d.engine.getCommitment(s.b1).state == T.State.ACTIVE, "B#1 is not ACTIVE: redeploy + seed");
        _snapshot("[0] Armed: B#1 (500) and C#1 (250) in escrow");

        // Step 1: critical release in Library A -> signed attestation -> oracle -> engine.
        EventOracle.EventAttestation memory att = EventOracle.EventAttestation({
            projectId: s.libraryA,
            eventType: uint8(T.EventType.CRITICAL_RELEASE),
            severity: uint8(T.Severity.CRITICAL),
            version: "v2.0.0-critical",
            evidenceURI: "simulated://scenario/library-a/releases/v2.0.0-critical",
            sourceId: keccak256(abi.encode("scenario", block.chainid, block.number, block.timestamp)),
            timestamp: uint64(block.timestamp)
        });
        (uint8 v, bytes32 r, bytes32 sg) = vm.sign(attesterPk, d.oracle.hashAttestation(att));
        bytes[] memory sigs = new bytes[](1);
        sigs[0] = abi.encodePacked(r, sg, v);
        vm.startBroadcast(relayerPk);
        d.oracle.attest(att, sigs);
        vm.stopBroadcast();
        _snapshot("[1] Library A CRITICAL release attested (attester signed, relayer submitted)");

        // Step 2: contributor submits the migration PR as a claim.
        string memory pr = _str("SCENARIO_PR_URL", "https://github.com/cascade-demo/project-b/pull/1");
        uint256 claimIdx = d.engine.getClaims(s.b1).length;
        vm.startBroadcast(contributorPk);
        d.engine.submitClaim(s.b1, pr);
        vm.stopBroadcast();
        _snapshot(string.concat("[2] Contributor claimed B#1 with ", pr));

        // Step 3: B maintainer approves -> B#1 pays the contributor -> C#1 reacts in the same tx.
        uint256 before = d.usdc.balanceOf(contributor);
        vm.startBroadcast(bPk);
        d.engine.approveClaim(s.b1, claimIdx);
        vm.stopBroadcast();
        _snapshot("[3] B maintainer approved: cascade executed in ONE transaction");

        T.Commitment memory b1 = d.engine.getCommitment(s.b1);
        T.Commitment memory c1 = d.engine.getCommitment(s.c1);
        require(b1.state == T.State.EXECUTED && c1.state == T.State.EXECUTED, "cascade did not complete");
        require(d.engine.executedRecipient(s.c1) == contributor, "match did not reach the contributor");

        console2.log("-----------------------------------------------------");
        console2.log(" B#1 EXECUTED (depth", b1.depth, ") -> contributor +", _fmt(b1.amount));
        console2.log(" C#1 EXECUTED (depth", c1.depth, ") -> contributor +", _fmt(c1.amount));
        console2.log(" Contributor received in total:", _fmt(d.usdc.balanceOf(contributor) - before));
        console2.log("=====================================================");
    }

    function _snapshot(string memory label) private view {
        console2.log("");
        console2.log(label);
        console2.log("   B#1:", _stateName(d.engine.getCommitment(s.b1).state));
        console2.log("   C#1:", _stateName(d.engine.getCommitment(s.c1).state));
        console2.log("   contributor :", _fmt(d.usdc.balanceOf(contributor)));
        console2.log("   engine escrow:", _fmt(d.usdc.balanceOf(address(d.engine))));
        console2.log("   B maintainer :", _fmt(d.usdc.balanceOf(bMaint)));
        console2.log("   C maintainer :", _fmt(d.usdc.balanceOf(cMaint)));
    }
}
