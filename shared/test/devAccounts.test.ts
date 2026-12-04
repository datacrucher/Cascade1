import { mnemonicToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { ANVIL_DEV_ADDRESSES, isAnvilDevAddress } from "../src/devAccounts";

const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

describe("ANVIL_DEV_ADDRESSES", () => {
  it("are exactly Anvil's first 10 accounts (derived from its public mnemonic)", () => {
    const derived = Array.from({ length: 10 }, (_, i) => mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: i }).address);
    expect([...ANVIL_DEV_ADDRESSES]).toEqual(derived);
  });

  it("isAnvilDevAddress is case-insensitive and rejects other addresses", () => {
    expect(isAnvilDevAddress(ANVIL_DEV_ADDRESSES[7].toLowerCase())).toBe(true);
    expect(isAnvilDevAddress("0x0000000000000000000000000000000000000001")).toBe(false);
  });
});
