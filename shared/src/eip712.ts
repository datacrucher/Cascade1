import { domainSeparator, hashTypedData, type Address, type Hex } from "viem";

/** EIP-712 domain for EventOracle attestations. */
export const EIP712_DOMAIN_NAME = "CascadeOracle";
export const EIP712_DOMAIN_VERSION = "1";

export function oracleDomain(chainId: number, verifyingContract: Address) {
  return {
    name: EIP712_DOMAIN_NAME,
    version: EIP712_DOMAIN_VERSION,
    chainId,
    verifyingContract,
  } as const;
}

/** Field order MUST match the Solidity typehash in EventOracle. */
export const EVENT_ATTESTATION_TYPES = {
  EventAttestation: [
    { name: "projectId", type: "uint256" },
    { name: "eventType", type: "uint8" },
    { name: "severity", type: "uint8" },
    { name: "version", type: "string" },
    { name: "evidenceURI", type: "string" },
    { name: "sourceId", type: "bytes32" },
    { name: "timestamp", type: "uint64" },
  ],
} as const;

export const EVENT_ATTESTATION_TYPESTRING =
  "EventAttestation(uint256 projectId,uint8 eventType,uint8 severity,string version,string evidenceURI,bytes32 sourceId,uint64 timestamp)";

/** Matches the EventOracle.EventAttestation struct (and the `attest` ABI tuple). */
export interface EventAttestation {
  projectId: bigint;
  eventType: number;
  severity: number;
  version: string;
  evidenceURI: string;
  sourceId: Hex;
  timestamp: bigint;
}

/** Full typed-data payload for viem's signTypedData / recoverTypedDataAddress. */
export function attestationTypedData(chainId: number, oracle: Address, a: EventAttestation) {
  return {
    domain: oracleDomain(chainId, oracle),
    types: EVENT_ATTESTATION_TYPES,
    primaryType: "EventAttestation",
    message: a,
  } as const;
}

/** Same value as EventOracle.hashAttestation(a): the digest attesters sign and the on-chain eventId. */
export function hashAttestation(chainId: number, oracle: Address, a: EventAttestation): Hex {
  return hashTypedData(attestationTypedData(chainId, oracle, a));
}

/** Same value as EventOracle.domainSeparator(). */
export function oracleDomainSeparator(chainId: number, oracle: Address): Hex {
  return domainSeparator({ domain: oracleDomain(chainId, oracle) });
}
