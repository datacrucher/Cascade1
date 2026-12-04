import { describe, expect, it } from "vitest";
import { recoverTypedDataAddress, keccak256, toBytes, type Hex } from "viem";
import { attestationTypedData, EVENT_ATTESTATION_TYPESTRING, oracleDomainSeparator, type EventAttestation } from "@cascade/shared";
import { createSigner } from "../src/signer";

// Golden vector, also asserted on-chain by contracts/test/GoldenVector.t.sol (EventOracle deployed at ORACLE,
// chainId 31337): the contract computes GOLDEN_DIGEST and accepts GOLDEN_SIG from ATTESTER.
const ORACLE = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0";
const ATTESTER_KEY: Hex = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"; // Anvil #1 (public)
const ATTESTER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const GOLDEN_DIGEST = "0xa5af7b9cbc2be7fa6c231995ea4f3218eeca35eec8cc669b60de1db4419176bc";
const GOLDEN_SIG =
  "0x828f4d7636b50040cec2624bb6d595275837eadb752b44037b83a306e3a73e1f089198aa72457357172098403fcd3169df56cc6d4ee192160acde131cce4d3af1c";

const golden: EventAttestation = {
  projectId: 1n,
  eventType: 1,
  severity: 3,
  version: "v2.0.0-critical",
  evidenceURI: "https://github.com/cascade-demo/library-a/releases/tag/v2.0.0-critical",
  sourceId: keccak256(toBytes("golden-delivery-0001")),
  timestamp: 1750000000n,
};

describe("EIP-712 attester signer", () => {
  const signer = createSigner(ATTESTER_KEY, 31337, ORACLE);

  it("uses the attester key's address", () => {
    expect(signer.address).toBe(ATTESTER);
  });

  it("digest matches what EventOracle.hashAttestation computes (golden vector)", () => {
    expect(signer.digest(golden)).toBe(GOLDEN_DIGEST);
  });

  it("signature matches the golden signature the contract accepts", async () => {
    expect(await signer.sign(golden)).toBe(GOLDEN_SIG);
  });

  it("signature recovers to the attester", async () => {
    const sig = await signer.sign(golden);
    const recovered = await recoverTypedDataAddress({ ...attestationTypedData(31337, ORACLE, golden), signature: sig });
    expect(recovered).toBe(ATTESTER);
  });

  it("any field change changes the digest (no field is left unsigned)", () => {
    const fields: Partial<EventAttestation>[] = [
      { projectId: 2n },
      { eventType: 2 },
      { severity: 2 },
      { version: "v2.0.1-critical" },
      { evidenceURI: "simulated://x" },
      { sourceId: keccak256(toBytes("other")) },
      { timestamp: 1750000001n },
    ];
    for (const patch of fields) expect(signer.digest({ ...golden, ...patch })).not.toBe(GOLDEN_DIGEST);
  });

  it("domain is bound to chain and oracle address", () => {
    expect(createSigner(ATTESTER_KEY, 11155111, ORACLE).digest(golden)).not.toBe(GOLDEN_DIGEST);
    expect(oracleDomainSeparator(31337, ORACLE)).not.toBe(oracleDomainSeparator(11155111, ORACLE));
    expect(EVENT_ATTESTATION_TYPESTRING).toContain("bytes32 sourceId");
  });
});
