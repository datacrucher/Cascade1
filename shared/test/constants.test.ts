import { describe, expect, it } from "vitest";
import { keccak256, toHex } from "viem";
import { EVENT_ATTESTATION_TYPES, EVENT_ATTESTATION_TYPESTRING, State, enumName, upstreamTriggerKey } from "../src";

describe("shared constants", () => {
  it("type string matches the typed-data field list", () => {
    const fields = EVENT_ATTESTATION_TYPES.EventAttestation.map((f) => `${f.type} ${f.name}`).join(",");
    expect(`EventAttestation(${fields})`).toBe(EVENT_ATTESTATION_TYPESTRING);
    expect(keccak256(toHex(EVENT_ATTESTATION_TYPESTRING))).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("enum reverse lookup", () => {
    expect(enumName(State, 3)).toBe("EXECUTED");
  });

  it("trigger keys are deterministic and distinct", () => {
    expect(upstreamTriggerKey(1n, 1)).toBe(upstreamTriggerKey(1n, 1));
    expect(upstreamTriggerKey(1n, 1)).not.toBe(upstreamTriggerKey(1n, 2));
  });
});
