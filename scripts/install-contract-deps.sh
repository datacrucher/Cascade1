#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/contracts"
mkdir -p lib

# Pin upstream tags so CI does not depend on missing Git submodule pointers.
# This also supports repositories populated through GitHub's browser uploader.
if [[ ! -f lib/openzeppelin-contracts/contracts/token/ERC20/IERC20.sol ]]; then
  rm -rf lib/openzeppelin-contracts
  git clone --depth 1 --branch v5.1.0 \
    https://github.com/OpenZeppelin/openzeppelin-contracts.git \
    lib/openzeppelin-contracts
fi

if [[ ! -f lib/forge-std/src/Test.sol ]]; then
  rm -rf lib/forge-std
  git clone --depth 1 --branch v1.9.6 \
    https://github.com/foundry-rs/forge-std.git \
    lib/forge-std
fi
