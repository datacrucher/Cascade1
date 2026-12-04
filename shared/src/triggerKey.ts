import { encodeAbiParameters, keccak256, type Hex } from "viem";
import { TriggerKind } from "./constants";

/** keccak256(abi.encode(TriggerKind.UPSTREAM_EVENT, projectId, eventType)) */
export function upstreamTriggerKey(projectId: bigint, eventType: number): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint8" }, { type: "uint256" }, { type: "uint8" }],
      [TriggerKind.UPSTREAM_EVENT, projectId, eventType],
    ),
  );
}

/** keccak256(abi.encode(TriggerKind.COMMITMENT_EXECUTED, sourceCommitmentId)) */
export function executedTriggerKey(sourceCommitmentId: bigint): Hex {
  return keccak256(
    encodeAbiParameters([{ type: "uint8" }, { type: "uint256" }], [TriggerKind.COMMITMENT_EXECUTED, sourceCommitmentId]),
  );
}
