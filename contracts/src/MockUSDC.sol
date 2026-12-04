// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSDC
/// @notice Testnet-only 6-decimal stablecoin with an open, per-call-capped faucet.
contract MockUSDC is ERC20 {
    /// @notice Maximum amount a single mint() call may create (100,000 USDC).
    uint256 public constant MAX_MINT_PER_CALL = 100_000e6;

    error MintCapExceeded(uint256 requested, uint256 cap);

    constructor() ERC20("Mock USDC", "USDC") {}

    /// @inheritdoc ERC20
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Faucet: mint `amount` (6 decimals) to `to`. Anyone may call; capped per call.
    function mint(address to, uint256 amount) external {
        if (amount > MAX_MINT_PER_CALL) revert MintCapExceeded(amount, MAX_MINT_PER_CALL);
        _mint(to, amount);
    }
}
