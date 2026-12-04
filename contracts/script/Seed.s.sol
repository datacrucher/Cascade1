// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {CascadeScript} from "./CascadeScript.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";

/// @notice Seeds the demo ecosystem on a fresh deployment:
///         Library A, Project B (2 maintainers, 1-of-2), Project C; dependencies A→B, A→C; USDC for B and C;
///         B#1 (if SEED_CREATE_B1, default true) and C#1: WHEN B#1 EXECUTED → MATCH_CLAIMANT 250 USDC.
/// @dev SEED_STEP splits the work so each run has ONE signer (a browser wallet signs as one account per run):
///        projects  deployer: registers the three projects, mints MockUSDC to the B and C maintainers and, off
///                  Anvil, tops up the demo wallets and relayer with gas ETH.
///        b         B maintainer: adds the A → B edge and, if SEED_CREATE_B1, creates B#1.
///        c         C maintainer: adds the A → C edge, creates C#1, writes shared/addresses/<chainId>.seed.json.
///        all       (default) the three in order; needs SIGNER=key.
///      Each step reads what the previous ones did from the chain, so a step can be re-run after a failed or
///      rejected transaction. If SEED_CREATE_B1=false, C#1 subscribes to the NEXT commitment id, so B#1 must be
///      the next commitment created (live in the demo).
contract Seed is CascadeScript {
    uint256 internal constant B1_AMOUNT = 500 * USDC;
    uint256 internal constant C1_AMOUNT = 250 * USDC;
    uint256 internal constant FAUCET = 10_000 * USDC;

    Deployment internal d;
    SeedInfo internal s;
    string internal repoA;
    string internal repoB;
    string internal repoC;

    function run() external returns (SeedInfo memory) {
        d = _loadDeployment();
        repoA = _str("REPO_A_URL", "https://github.com/cascade-demo/library-a");
        repoB = _str("REPO_B_URL", "https://github.com/cascade-demo/project-b");
        repoC = _str("REPO_C_URL", "https://github.com/cascade-demo/project-c");
        s.b1Created = vm.envOr("SEED_CREATE_B1", true);

        string memory step = vm.envOr("SEED_STEP", string("all"));
        bytes32 h = keccak256(bytes(step));
        if (h == keccak256("all") || h == keccak256("")) {
            require(
                _signsWithKeys(),
                "Seed: a wallet signs as one account per run, so seed in steps: pnpm seed:projects, seed:b, seed:c"
            );
            _stepProjects();
            _stepB();
            _stepC();
        } else if (h == keccak256("projects")) {
            _stepProjects();
        } else if (h == keccak256("b")) {
            _stepB();
        } else if (h == keccak256("c")) {
            _stepC();
        } else {
            revert(string.concat("SEED_STEP must be all, projects, b or c, got \"", step, "\""));
        }
        return s;
    }

    // ───────────────────────── steps ─────────────────────────

    /// @dev Projects + faucet. The deployer pays gas; registration is permissionless.
    function _stepProjects() private {
        require(
            d.registry.projectIdByRepo(repoA) == 0,
            "Seed: this deployment is already seeded. Redeploy first for a fresh run."
        );
        address aMaint = _roleAddr("A_MAINTAINER", ANVIL_6);
        address bMaint = _roleAddr("B_MAINTAINER", ANVIL_3);
        address bMaint2 = _addr("B_MAINTAINER_2", ANVIL_7_ADDR);
        address cMaint = _roleAddr("C_MAINTAINER", ANVIL_5);
        require(bMaint != bMaint2, "Seed: B_MAINTAINER_2 must be a different address from the B maintainer");

        address[] memory am = new address[](1);
        am[0] = aMaint;
        address[] memory bm = new address[](2);
        bm[0] = bMaint;
        bm[1] = bMaint2;
        address[] memory cm = new address[](1);
        cm[0] = cMaint;

        address deployer = _broadcastAs("DEPLOYER", ANVIL_0);
        s.libraryA = d.registry.registerProject("Library A", repoA, am, 1);
        s.projectB = d.registry.registerProject("Project B", repoB, bm, 1);
        s.projectC = d.registry.registerProject("Project C", repoC, cm, 1);
        d.usdc.mint(bMaint, FAUCET);
        d.usdc.mint(cMaint, FAUCET);
        if (!_isAnvil()) _topUpGas(deployer, [bMaint, cMaint, aMaint]);
        vm.stopBroadcast();

        console2.log("== Seed step: projects ==");
        console2.log("Library A  id", s.libraryA, repoA);
        console2.log("Project B  id", s.projectB, repoB);
        console2.log("Project C  id", s.projectC, repoC);
        console2.log("Minted", _fmt(FAUCET), "each to the B and C maintainers");
    }

    /// @dev Project B depends on A and (optionally) arms B#1.
    function _stepB() private {
        _findProjects();
        address who = _broadcastAs("B_MAINTAINER", ANVIL_3);
        require(
            d.registry.isMaintainer(s.projectB, who), "Seed: the signer is not a Project B maintainer (wrong account?)"
        );

        if (!d.registry.hasDependency(s.projectB, s.libraryA)) d.registry.addDependency(s.projectB, s.libraryA);
        uint256 existing = _firstCommitmentOf(s.projectB);
        if (s.b1Created && existing == 0) {
            require(d.usdc.balanceOf(who) >= B1_AMOUNT, "Seed: the B maintainer has under 500 MockUSDC");
            (T.Trigger memory t, T.Condition memory c, T.Action memory a) = _b1Args(s.libraryA);
            d.usdc.approve(address(d.engine), B1_AMOUNT);
            s.b1 = d.engine.createCommitment(s.projectB, t, c, a, B1_AMOUNT);
        }
        vm.stopBroadcast();

        console2.log("== Seed step: b ==");
        console2.log("Edge: A -> B");
        if (!s.b1Created) console2.log("B#1 not created (SEED_CREATE_B1=false): build it live after seed:c");
        else if (existing != 0) console2.log("B#1 already exists, id", existing);
        else console2.log("B#1 id", s.b1, ": WHEN A CRITICAL_RELEASE (>= HIGH) -> RELEASE_BOUNTY", _fmt(B1_AMOUNT));
    }

    /// @dev Project C depends on A and arms C#1, reacting to B#1's execution. Writes the seed file.
    function _stepC() private {
        _findProjects();
        address who = _broadcastAs("C_MAINTAINER", ANVIL_5);
        require(
            d.registry.isMaintainer(s.projectC, who), "Seed: the signer is not a Project C maintainer (wrong account?)"
        );
        require(
            _firstCommitmentOf(s.projectC) == 0,
            "Seed: Project C already has a commitment (C#1). Redeploy first for a fresh run."
        );

        uint256 count = d.engine.commitmentCount();
        s.c1 = count + 1;
        if (s.b1Created) {
            s.b1 = _firstCommitmentOf(s.projectB);
            require(s.b1 != 0, "Seed: B#1 not found: run the b step first (pnpm seed:b)");
        } else {
            require(
                _firstCommitmentOf(s.projectB) == 0,
                "Seed: SEED_CREATE_B1=false, but Project B already has a commitment. Redeploy, or set it to true."
            );
            s.b1 = count + 2;
        }
        require(d.usdc.balanceOf(who) >= C1_AMOUNT, "Seed: the C maintainer has under 250 MockUSDC");

        if (!d.registry.hasDependency(s.projectC, s.libraryA)) d.registry.addDependency(s.projectC, s.libraryA);
        (T.Trigger memory t, T.Condition memory c, T.Action memory a) = _c1Args(s.b1);
        d.usdc.approve(address(d.engine), C1_AMOUNT);
        require(d.engine.createCommitment(s.projectC, t, c, a, C1_AMOUNT) == s.c1, "Seed: unexpected C#1 id");
        vm.stopBroadcast();

        _writeSeed();
        _log();
    }

    // ───────────────────────── helpers ─────────────────────────

    function _findProjects() private {
        s.libraryA = d.registry.projectIdByRepo(repoA);
        s.projectB = d.registry.projectIdByRepo(repoB);
        s.projectC = d.registry.projectIdByRepo(repoC);
        require(
            s.libraryA != 0 && s.projectB != 0 && s.projectC != 0,
            "Seed: projects not registered: run the projects step first (pnpm seed:projects), with the same REPO_*_URL"
        );
    }

    /// @dev Lowest commitment id owned by `projectId`, or 0 if it has none.
    function _firstCommitmentOf(uint256 projectId) private view returns (uint256) {
        uint256 count = d.engine.commitmentCount();
        for (uint256 id = 1; id <= count; ++id) {
            if (d.engine.getCommitment(id).ownerProject == projectId) return id;
        }
        return 0;
    }

    function _writeSeed() private {
        string memory k = "seed";
        vm.serializeUint(k, "libraryA", s.libraryA);
        vm.serializeUint(k, "projectB", s.projectB);
        vm.serializeUint(k, "projectC", s.projectC);
        vm.serializeUint(k, "b1", s.b1);
        vm.serializeUint(k, "c1", s.c1);
        string memory json = vm.serializeBool(k, "b1Created", s.b1Created);
        vm.writeJson(json, _seedPath());
    }

    function _log() private view {
        console2.log("== Cascade seeded ==");
        console2.log("Library A  id", s.libraryA, repoA);
        console2.log("Project B  id", s.projectB, repoB);
        console2.log("Project C  id", s.projectC, repoC);
        console2.log("Edges: A -> B, A -> C");
        if (s.b1Created) {
            console2.log("B#1 id", s.b1, ": WHEN A CRITICAL_RELEASE (>= HIGH) -> RELEASE_BOUNTY", _fmt(B1_AMOUNT));
        } else {
            console2.log("B#1 NOT created. It MUST be the next commitment, expected id", s.b1);
        }
        console2.log("C#1 id", s.c1, ": WHEN B#1 EXECUTED -> MATCH_CLAIMANT", _fmt(C1_AMOUNT));
        console2.log("Engine escrow:", _fmt(d.usdc.balanceOf(address(d.engine))));
        console2.log("Seed info written to", _seedPath());
    }

    /// @dev Non-Anvil only: the deployer forwards a little ETH to demo wallets (incl. contributor and relayer)
    ///      that are low on gas, so they can sign their own transactions.
    function _topUpGas(address deployer, address[3] memory maintainers) private {
        uint256 target = vm.envOr("SEED_ETH_TOPUP_WEI", uint256(0.02 ether));
        address[5] memory who =
            [maintainers[0], maintainers[1], maintainers[2], _envRoleAddr("CONTRIBUTOR"), _envRoleAddr("RELAYER")];
        for (uint256 i; i < who.length; ++i) {
            if (who[i] != address(0) && who[i] != deployer && who[i].balance < target) {
                payable(who[i]).transfer(target - who[i].balance);
            }
        }
    }
}
