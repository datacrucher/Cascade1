// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {EventOracle} from "../src/EventOracle.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {CascadeTypes as T} from "../src/CascadeTypes.sol";

/// @notice Shared helpers for Deploy / Seed / Scenario: env keys, signing mode, deployment JSON, formatting.
/// @dev On Anvil (31337) every key falls back to Anvil's public dev accounts, so scripts work without a .env.
///      On any other chain every key (or, with a wallet signer, every role address) is required from the environment.
///
///      SIGNER picks who signs Deploy / Seed transactions:
///        key (default)  each role's <ROLE>_PRIVATE_KEY signs.
///        browser        a browser wallet (MetaMask) signs: the scripts need only <ROLE>_ADDRESS, and
///                       scripts/forge-script.mjs starts forge with `--browser --sender <address>`.
///                       One wallet account per run, so Seed runs in steps.
///        unlocked       Anvil only: Anvil's unlocked accounts sign (`--unlocked --sender`), which runs the
///                       browser path end to end without a wallet.
abstract contract CascadeScript is Script {
    // Anvil default accounts (PUBLIC test keys: never use on a real network).
    uint256 internal constant ANVIL_0 = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80; // deployer
    uint256 internal constant ANVIL_1 = 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d; // attester
    uint256 internal constant ANVIL_2 = 0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a; // relayer
    uint256 internal constant ANVIL_3 = 0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6; // B maintainer
    uint256 internal constant ANVIL_4 = 0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a; // contributor
    uint256 internal constant ANVIL_5 = 0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba; // C maintainer
    uint256 internal constant ANVIL_6 = 0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e; // A maintainer
    address internal constant ANVIL_7_ADDR = 0x14dC79964da2C08b23698B3D3cc7Ca32193d9955; // 2nd B maintainer

    uint256 internal constant USDC = 1e6;

    struct Deployment {
        MockUSDC usdc;
        ProjectRegistry registry;
        EventOracle oracle;
        CommitmentEngine engine;
        uint256 deployBlock;
    }

    struct SeedInfo {
        uint256 libraryA;
        uint256 projectB;
        uint256 projectC;
        uint256 b1;
        uint256 c1;
        bool b1Created;
    }

    // ───────────────────────── env ─────────────────────────

    function _isAnvil() internal view returns (bool) {
        return block.chainid == 31337;
    }

    function _key(string memory name, uint256 anvilDefault) internal view returns (uint256 pk) {
        if (_isAnvil()) return vm.envOr(name, anvilDefault);
        pk = vm.envUint(name);
        _requireNotDevAccount(name, vm.addr(pk));
    }

    function _addr(string memory name, address anvilDefault) internal view returns (address a) {
        if (_isAnvil()) return vm.envOr(name, anvilDefault);
        a = vm.envAddress(name);
        _requireNotDevAccount(name, a);
    }

    /// @dev Off Anvil, refuse Anvil's public dev accounts: funded ones get swept by bots, and as a
    ///      maintainer anyone could approve claims. Mirrors shared/src/devAccounts.ts.
    function _requireNotDevAccount(string memory name, address a) internal view {
        if (_isAnvil()) return;
        address[10] memory dev = [
            0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266,
            0x70997970C51812dc3A010C7d01b50e0d17dc79C8,
            0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC,
            0x90F79bf6EB2c4f870365E785982E1f101E93b906,
            0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65,
            0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc,
            0x976EA74026E726554dB657fA54763abd0C3a0aa9,
            0x14dC79964da2C08b23698B3D3cc7Ca32193d9955,
            0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f,
            0xa0Ee7A142d267C1f36714E4a8F75612F20a79720
        ];
        for (uint256 i; i < dev.length; ++i) {
            if (a == dev[i]) {
                revert(string.concat(name, " is an Anvil PUBLIC dev account: never use it off chain 31337"));
            }
        }
    }

    function _str(string memory name, string memory dflt) internal view returns (string memory) {
        return vm.envOr(name, dflt);
    }

    // ───────────────────────── signing ─────────────────────────

    /// @dev True when role private keys sign (SIGNER=key or unset); false for a wallet (browser | unlocked).
    function _signsWithKeys() internal view returns (bool) {
        return _parseSigner(vm.envOr("SIGNER", string("")), _isAnvil());
    }

    function _parseSigner(string memory mode, bool anvil) internal pure returns (bool keys) {
        bytes32 h = keccak256(bytes(mode));
        if (h == keccak256("") || h == keccak256("key")) return true;
        if (h == keccak256("browser")) return false;
        if (h == keccak256("unlocked")) {
            require(anvil, "SIGNER=unlocked works only on Anvil (31337): use SIGNER=browser to sign with MetaMask");
            return false;
        }
        revert(string.concat("SIGNER must be key, browser or unlocked, got \"", mode, "\""));
    }

    /// @dev A role's address from <ROLE>_ADDRESS or <ROLE>_PRIVATE_KEY (both set: they must agree), else address(0).
    ///      Anvil's public dev accounts are refused off chain 31337.
    function _envRoleAddr(string memory role) internal view returns (address a) {
        string memory addrName = string.concat(role, "_ADDRESS");
        string memory keyName = string.concat(role, "_PRIVATE_KEY");
        a = vm.envOr(addrName, address(0));
        uint256 pk = vm.envOr(keyName, uint256(0));
        if (pk != 0) {
            address fromKey = vm.addr(pk);
            if (a == address(0)) {
                a = fromKey;
            } else if (a != fromKey) {
                revert(string.concat(addrName, " is not the address of ", keyName, ": fix or remove one"));
            }
        }
        if (a != address(0)) _requireNotDevAccount(role, a);
    }

    /// @dev Like _envRoleAddr, but required: Anvil falls back to its dev account `anvilDefault`.
    function _roleAddr(string memory role, uint256 anvilDefault) internal view returns (address a) {
        a = _envRoleAddr(role);
        if (a != address(0)) return a;
        if (_isAnvil()) return vm.addr(anvilDefault);
        revert(string.concat("Set ", role, "_ADDRESS (or ", role, "_PRIVATE_KEY) in .env"));
    }

    /// @dev Starts broadcasting as `role`. SIGNER=key signs with <ROLE>_PRIVATE_KEY; a wallet signer broadcasts as
    ///      the role's address, which must be the account forge was started with (forge-script.mjs passes --sender).
    function _broadcastAs(string memory role, uint256 anvilDefault) internal returns (address who) {
        who = _roleAddr(role, anvilDefault);
        if (_signsWithKeys()) {
            uint256 pk = _key(string.concat(role, "_PRIVATE_KEY"), anvilDefault);
            require(
                vm.addr(pk) == who,
                string.concat(role, "_ADDRESS is not the address of ", role, "_PRIVATE_KEY (or its Anvil default)")
            );
            vm.startBroadcast(pk);
        } else {
            vm.startBroadcast(who);
        }
    }

    // ───────────────────────── deployment files ─────────────────────────
    // Paths are relative to contracts/ (fs_permissions in foundry.toml).

    function _deploymentPath() internal view returns (string memory) {
        return string.concat("../shared/addresses/", vm.toString(block.chainid), ".json");
    }

    function _seedPath() internal view returns (string memory) {
        return string.concat("../shared/addresses/", vm.toString(block.chainid), ".seed.json");
    }

    function _loadDeployment() internal view returns (Deployment memory d) {
        string memory json = vm.readFile(_deploymentPath());
        d.usdc = MockUSDC(vm.parseJsonAddress(json, ".mockUSDC"));
        d.registry = ProjectRegistry(vm.parseJsonAddress(json, ".projectRegistry"));
        d.oracle = EventOracle(vm.parseJsonAddress(json, ".eventOracle"));
        d.engine = CommitmentEngine(vm.parseJsonAddress(json, ".commitmentEngine"));
        d.deployBlock = vm.parseJsonUint(json, ".deployBlock");
        require(
            address(d.engine).code.length > 0,
            "No contracts at the recorded addresses (was the chain restarted?). Run the deploy script again."
        );
    }

    function _loadSeed() internal view returns (SeedInfo memory s) {
        string memory json = vm.readFile(_seedPath());
        s.libraryA = vm.parseJsonUint(json, ".libraryA");
        s.projectB = vm.parseJsonUint(json, ".projectB");
        s.projectC = vm.parseJsonUint(json, ".projectC");
        s.b1 = vm.parseJsonUint(json, ".b1");
        s.c1 = vm.parseJsonUint(json, ".c1");
        s.b1Created = vm.parseJsonBool(json, ".b1Created");
    }

    // ───────────────────────── commitment templates ─────────────────────────

    /// @dev B#1: WHEN Library A CRITICAL_RELEASE, IF severity >= HIGH, claim + 1 approval, 7 days → RELEASE_BOUNTY.
    function _b1Args(uint256 libraryA)
        internal
        view
        returns (T.Trigger memory t, T.Condition memory c, T.Action memory a)
    {
        t = T.Trigger({
            kind: T.TriggerKind.UPSTREAM_EVENT,
            projectId: libraryA,
            eventType: T.EventType.CRITICAL_RELEASE,
            sourceCommitmentId: 0
        });
        c = T.Condition({
            minSeverity: T.Severity.HIGH,
            requiresClaim: true,
            approvalsRequired: 1,
            deadline: uint64(block.timestamp + 7 days)
        });
        a = T.Action({actionType: T.ActionType.RELEASE_BOUNTY, streamId: 0});
    }

    /// @dev C#1: WHEN `source` EXECUTED → MATCH_CLAIMANT (auto, no claim), 7 days.
    function _c1Args(uint256 source)
        internal
        view
        returns (T.Trigger memory t, T.Condition memory c, T.Action memory a)
    {
        t = T.Trigger({
            kind: T.TriggerKind.COMMITMENT_EXECUTED,
            projectId: 0,
            eventType: T.EventType.NONE,
            sourceCommitmentId: source
        });
        c = T.Condition({
            minSeverity: T.Severity.LOW,
            requiresClaim: false,
            approvalsRequired: 0,
            deadline: uint64(block.timestamp + 7 days)
        });
        a = T.Action({actionType: T.ActionType.MATCH_CLAIMANT, streamId: 0});
    }

    // ───────────────────────── formatting ─────────────────────────

    function _fmt(uint256 amount) internal pure returns (string memory) {
        uint256 cents = (amount % USDC) / 1e4;
        return string.concat(vm.toString(amount / USDC), ".", cents < 10 ? "0" : "", vm.toString(cents), " USDC");
    }

    function _stateName(T.State s) internal pure returns (string memory) {
        if (s == T.State.ACTIVE) return "ACTIVE";
        if (s == T.State.TRIGGERED) return "TRIGGERED";
        if (s == T.State.CLAIMED) return "CLAIMED";
        if (s == T.State.EXECUTED) return "EXECUTED";
        if (s == T.State.EXPIRED) return "EXPIRED";
        return "REFUNDED";
    }
}
