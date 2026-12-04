#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/contracts"
mkdir -p lib

# Always replace the checkout with known tags. The repository's compiler is
# pinned to Solidity 0.8.24; newer OpenZeppelin revisions require a newer solc.
rm -rf lib/openzeppelin-contracts lib/forge-std

git clone --depth 1 --branch v5.1.0 \
  https://github.com/OpenZeppelin/openzeppelin-contracts.git \
  lib/openzeppelin-contracts

git clone --depth 1 --branch v1.9.6 \
  https://github.com/foundry-rs/forge-std.git \
  lib/forge-std
