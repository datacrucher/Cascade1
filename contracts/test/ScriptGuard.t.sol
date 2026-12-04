// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CascadeScript} from "../script/CascadeScript.sol";

contract GuardHarness is CascadeScript {
    function key(string memory name, uint256 anvilDefault) external view returns (uint256) {
        return _key(name, anvilDefault);
    }

    function addr(string memory name, address anvilDefault) external view returns (address) {
        return _addr(name, anvilDefault);
    }

    function roleAddr(string memory role, uint256 anvilDefault) external view returns (address) {
        return _roleAddr(role, anvilDefault);
    }

    function envRoleAddr(string memory role) external view returns (address) {
        return _envRoleAddr(role);
    }

    function parseSigner(string memory mode, bool anvil) external pure returns (bool) {
        return _parseSigner(mode, anvil);
    }
}

/// @notice The deploy/seed scripts must never sign with, or register, Anvil's public dev accounts off chain 31337.
contract ScriptGuardTest is Test {
    GuardHarness internal h;
    string internal constant ANVIL_0_HEX = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

    function setUp() public {
        h = new GuardHarness();
    }

    function test_anvil_fallsBackToDevDefaults() public {
        vm.chainId(31337);
        assertEq(h.key("CASCADE_GUARD_UNSET_1", 0xabc), 0xabc);
        assertEq(h.addr("CASCADE_GUARD_UNSET_2", address(0xbeef)), address(0xbeef));
    }

    function test_offAnvil_rejectsDevKey() public {
        vm.chainId(11155111);
        vm.setEnv("CASCADE_GUARD_KEY_DEV", ANVIL_0_HEX);
        vm.expectRevert(bytes("CASCADE_GUARD_KEY_DEV is an Anvil PUBLIC dev account: never use it off chain 31337"));
        h.key("CASCADE_GUARD_KEY_DEV", 0);
    }

    function test_offAnvil_rejectsDevAddress() public {
        vm.chainId(11155111);
        vm.setEnv("CASCADE_GUARD_ADDR_DEV", "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955");
        vm.expectRevert(bytes("CASCADE_GUARD_ADDR_DEV is an Anvil PUBLIC dev account: never use it off chain 31337"));
        h.addr("CASCADE_GUARD_ADDR_DEV", address(0));
    }

    function test_offAnvil_acceptsFreshKey() public {
        vm.chainId(11155111);
        uint256 fresh = uint256(keccak256("cascade fresh test key"));
        vm.setEnv("CASCADE_GUARD_KEY_OK", vm.toString(bytes32(fresh)));
        assertEq(h.key("CASCADE_GUARD_KEY_OK", 0), fresh);
    }

    function test_offAnvil_requiresEnv() public {
        vm.chainId(11155111);
        vm.expectRevert();
        h.key("CASCADE_GUARD_UNSET_3", 0xabc);
    }

    // ── role addresses (SIGNER=browser needs only <ROLE>_ADDRESS) ──
    // Env names are unique per test: forge runs tests in parallel and vm.setEnv is process-wide.

    function test_role_anvilFallsBackToDevAccount() public {
        vm.chainId(31337);
        assertEq(h.roleAddr("CASCADE_GUARD_R_UNSET1", 0xabc), vm.addr(0xabc));
        assertEq(h.envRoleAddr("CASCADE_GUARD_R_UNSET1"), address(0));
    }

    function test_role_offAnvil_acceptsAddressOnly() public {
        vm.chainId(11155111);
        address wallet = makeAddr("metamask account");
        vm.setEnv("CASCADE_GUARD_R_ADDR_ADDRESS", vm.toString(wallet));
        assertEq(h.roleAddr("CASCADE_GUARD_R_ADDR", 0), wallet);
    }

    function test_role_offAnvil_derivesFromKey() public {
        vm.chainId(11155111);
        uint256 pk = uint256(keccak256("cascade role key"));
        vm.setEnv("CASCADE_GUARD_R_KEY_PRIVATE_KEY", vm.toString(bytes32(pk)));
        assertEq(h.roleAddr("CASCADE_GUARD_R_KEY", 0), vm.addr(pk));
    }

    function test_role_addressAndKeyMustAgree() public {
        vm.chainId(11155111);
        uint256 pk = uint256(keccak256("cascade role key 2"));
        vm.setEnv("CASCADE_GUARD_R_BOTH_PRIVATE_KEY", vm.toString(bytes32(pk)));
        vm.setEnv("CASCADE_GUARD_R_BOTH_ADDRESS", vm.toString(makeAddr("someone else")));
        vm.expectRevert(
            bytes(
                "CASCADE_GUARD_R_BOTH_ADDRESS is not the address of CASCADE_GUARD_R_BOTH_PRIVATE_KEY: fix or remove one"
            )
        );
        h.roleAddr("CASCADE_GUARD_R_BOTH", 0);

        vm.setEnv("CASCADE_GUARD_R_BOTH_ADDRESS", vm.toString(vm.addr(pk)));
        assertEq(h.roleAddr("CASCADE_GUARD_R_BOTH", 0), vm.addr(pk));
    }

    function test_role_offAnvil_requiresEnv() public {
        vm.chainId(11155111);
        vm.expectRevert(bytes("Set CASCADE_GUARD_R_UNSET2_ADDRESS (or CASCADE_GUARD_R_UNSET2_PRIVATE_KEY) in .env"));
        h.roleAddr("CASCADE_GUARD_R_UNSET2", 0xabc);
    }

    function test_role_offAnvil_rejectsDevAddress() public {
        vm.chainId(11155111);
        vm.setEnv("CASCADE_GUARD_R_DEV_ADDRESS", "0x90F79bf6EB2c4f870365E785982E1f101E93b906");
        vm.expectRevert(bytes("CASCADE_GUARD_R_DEV is an Anvil PUBLIC dev account: never use it off chain 31337"));
        h.roleAddr("CASCADE_GUARD_R_DEV", 0);
    }

    // ── SIGNER ──

    function test_signer_modes() public view {
        assertTrue(h.parseSigner("", false));
        assertTrue(h.parseSigner("key", false));
        assertFalse(h.parseSigner("browser", false));
        assertFalse(h.parseSigner("unlocked", true));
    }

    function test_signer_unlockedOnlyOnAnvil() public {
        vm.expectRevert(bytes("SIGNER=unlocked works only on Anvil (31337): use SIGNER=browser to sign with MetaMask"));
        h.parseSigner("unlocked", false);
    }

    function test_signer_rejectsUnknown() public {
        vm.expectRevert(bytes("SIGNER must be key, browser or unlocked, got \"metamask\""));
        h.parseSigner("metamask", false);
    }
}
