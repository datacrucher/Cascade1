// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {CascadeScript} from "./CascadeScript.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {EventOracle} from "../src/EventOracle.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {IProjectRegistry} from "../src/interfaces/IProjectRegistry.sol";

/// @notice Deploys MockUSDC, ProjectRegistry, EventOracle, CommitmentEngine; wires oracle ↔ engine;
///         registers the attester (1-of-1); writes shared/addresses/<chainId>.json.
/// @dev env: DEPLOYER_PRIVATE_KEY (SIGNER=key) or DEPLOYER_ADDRESS (SIGNER=browser: MetaMask signs), and
///      ATTESTER_ADDRESS or ATTESTER_PRIVATE_KEY. Anvil defaults on 31337.
contract Deploy is CascadeScript {
    function run() external returns (Deployment memory d) {
        address deployer = _roleAddr("DEPLOYER", ANVIL_0);
        address attester = _roleAddr("ATTESTER", ANVIL_1);

        // Logs are fetched from here; the deploy txs land at or after this block.
        d.deployBlock = block.number;

        address[] memory attesters = new address[](1);
        attesters[0] = attester;

        _broadcastAs("DEPLOYER", ANVIL_0);
        d.usdc = new MockUSDC();
        d.registry = new ProjectRegistry();
        d.oracle = new EventOracle(deployer, attesters, 1);
        d.engine = new CommitmentEngine(d.usdc, IProjectRegistry(address(d.registry)), address(d.oracle));
        d.oracle.setEngine(address(d.engine));
        vm.stopBroadcast();

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "deployBlock", d.deployBlock);
        vm.serializeAddress(k, "deployer", deployer);
        vm.serializeAddress(k, "attester", attester);
        vm.serializeAddress(k, "mockUSDC", address(d.usdc));
        vm.serializeAddress(k, "projectRegistry", address(d.registry));
        vm.serializeAddress(k, "eventOracle", address(d.oracle));
        string memory json = vm.serializeAddress(k, "commitmentEngine", address(d.engine));
        vm.writeJson(json, _deploymentPath());

        console2.log("== Cascade deployed on chain", block.chainid, "==");
        console2.log("MockUSDC         ", address(d.usdc));
        console2.log("ProjectRegistry  ", address(d.registry));
        console2.log("EventOracle      ", address(d.oracle));
        console2.log("CommitmentEngine ", address(d.engine));
        console2.log("attester (1-of-1)", attester);
        console2.log("deployBlock      ", d.deployBlock);
        console2.log("written to       ", _deploymentPath());
    }
}
