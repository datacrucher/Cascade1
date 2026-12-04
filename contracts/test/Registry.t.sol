// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CascadeFixture} from "./utils/CascadeFixture.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {MockUSDC} from "../src/MockUSDC.sol";

contract RegistryTest is CascadeFixture {
    function test_seededGraph() public view {
        assertEq(registry.projectCount(), 3);
        (string memory name, string memory repo, address[] memory ms, uint8 th) = registry.getProject(B);
        assertEq(name, "Project B");
        assertEq(repo, "https://github.com/org/project-b");
        assertEq(ms.length, 2);
        assertEq(ms[0], bMaint);
        assertEq(th, 1);
        assertEq(registry.maintainerCount(B), 2);
        assertEq(registry.threshold(B), 1);
        assertTrue(registry.isMaintainer(B, bMaint2));
        assertFalse(registry.isMaintainer(B, cMaint));

        uint256[] memory depsB = registry.getDependencies(B);
        assertEq(depsB.length, 1);
        assertEq(depsB[0], A);
        assertTrue(registry.hasDependency(C, A));
        assertEq(registry.getDependencies(A).length, 0);
        assertEq(registry.projectIdByRepo("https://github.com/org/library-a"), A);
        assertEq(registry.projectIdByRepo("https://github.com/org/nope"), 0);
    }

    function test_register_validation() public {
        vm.expectRevert(ProjectRegistry.EmptyField.selector);
        registry.registerProject("", "https://x", _one(aMaint), 1);
        vm.expectRevert(ProjectRegistry.EmptyField.selector);
        registry.registerProject("X", "", _one(aMaint), 1);
        vm.expectRevert(ProjectRegistry.InvalidMaintainers.selector);
        registry.registerProject("X", "https://x", new address[](0), 1);
        vm.expectRevert(ProjectRegistry.InvalidMaintainers.selector);
        registry.registerProject("X", "https://x", new address[](21), 1);
        vm.expectRevert(ProjectRegistry.InvalidThreshold.selector);
        registry.registerProject("X", "https://x", _one(aMaint), 0);
        vm.expectRevert(ProjectRegistry.InvalidThreshold.selector);
        registry.registerProject("X", "https://x", _one(aMaint), 2);
        vm.expectRevert(ProjectRegistry.InvalidMaintainers.selector);
        registry.registerProject("X", "https://x", _one(address(0)), 1);
        vm.expectRevert(ProjectRegistry.InvalidMaintainers.selector);
        registry.registerProject("X", "https://x", _two(aMaint, aMaint), 1);
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.DuplicateRepo.selector, A));
        registry.registerProject("Dup", "https://github.com/org/library-a", _one(aMaint), 1);
    }

    function test_addDependency_rules() public {
        vm.prank(stranger);
        vm.expectRevert(ProjectRegistry.NotMaintainer.selector);
        registry.addDependency(C, B);

        vm.prank(bMaint); // maintains B, not C
        vm.expectRevert(ProjectRegistry.NotMaintainer.selector);
        registry.addDependency(C, B);

        vm.startPrank(cMaint);
        vm.expectRevert(ProjectRegistry.InvalidDependency.selector);
        registry.addDependency(C, C);
        vm.expectRevert(ProjectRegistry.InvalidDependency.selector);
        registry.addDependency(C, A); // already exists
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.UnknownProject.selector, 9));
        registry.addDependency(C, 9);
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.UnknownProject.selector, 0));
        registry.addDependency(0, A);

        vm.expectEmit(address(registry));
        emit ProjectRegistry.DependencyAdded(C, B);
        registry.addDependency(C, B);
        vm.stopPrank();
        assertEq(registry.getDependencies(C).length, 2);
    }

    function test_getters_unknownProject_revert() public {
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.UnknownProject.selector, 4));
        registry.getProject(4);
        vm.expectRevert(abi.encodeWithSelector(ProjectRegistry.UnknownProject.selector, 4));
        registry.getDependencies(4);
        assertFalse(registry.isMaintainer(4, aMaint));
        assertEq(registry.threshold(4), 0);
    }

    function test_mockUsdc_decimalsAndCap() public {
        assertEq(usdc.decimals(), 6);
        usdc.mint(stranger, usdc.MAX_MINT_PER_CALL());
        assertEq(usdc.balanceOf(stranger), 100_000 * USDC);
        uint256 cap = usdc.MAX_MINT_PER_CALL();
        vm.expectRevert(abi.encodeWithSelector(MockUSDC.MintCapExceeded.selector, cap + 1, cap));
        usdc.mint(stranger, cap + 1);
    }
}
