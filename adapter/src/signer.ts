import { attestationTypedData, hashAttestation, type EventAttestation } from "@cascade/shared";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export interface Signer {
  /** The attester address that must be registered in EventOracle. */
  address: Address;
  /** EIP-712 signature over EventOracle.hashAttestation(a). */
  sign(a: EventAttestation): Promise<Hex>;
  /** The digest (= on-chain eventId). */
  digest(a: EventAttestation): Hex;
}

/** Attester signer. Holds ONLY the attester key; it never sends transactions. */
export function createSigner(attesterKey: Hex, chainId: number, oracle: Address): Signer {
  const account = privateKeyToAccount(attesterKey);
  return {
    address: account.address,
    sign: (a) => account.signTypedData(attestationTypedData(chainId, oracle, a)),
    digest: (a) => hashAttestation(chainId, oracle, a),
  };
}
