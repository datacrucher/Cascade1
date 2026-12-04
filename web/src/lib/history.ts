import { commitmentEngineAbi, eventOracleAbi, projectRegistryAbi, type Deployment } from "@cascade/shared";
import type { AbiEvent, Address, Hex, PublicClient } from "viem";

const WANTED = new Set([
  "EventAttested",
  "CommitmentCreated",
  "CommitmentTriggered",
  "ClaimSubmitted",
  "ClaimApproved",
  "ClaimRejected",
  "CommitmentExecuted",
  "CommitmentRefunded",
  "ProjectRegistered",
  "DependencyAdded",
]);

/** Every Cascade event the UI cares about, across registry + oracle + engine. */
export const CASCADE_EVENTS = (
  [...projectRegistryAbi, ...eventOracleAbi, ...commitmentEngineAbi] as readonly { type: string; name?: string }[]
).filter((x) => x.type === "event" && WANTED.has(x.name ?? "")) as unknown as AbiEvent[];

export type EventName =
  | "EventAttested"
  | "CommitmentCreated"
  | "CommitmentTriggered"
  | "ClaimSubmitted"
  | "ClaimApproved"
  | "ClaimRejected"
  | "CommitmentExecuted"
  | "CommitmentRefunded"
  | "ProjectRegistered"
  | "DependencyAdded";

/** A decoded, normalised on-chain log. */
export interface ChainLog {
  key: string;
  eventName: EventName;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: Record<string, any>;
  blockNumber: bigint;
  logIndex: number;
  txHash: Hex;
  address: Address;
}

export function cascadeAddresses(d: Deployment): Address[] {
  return [d.projectRegistry, d.eventOracle, d.commitmentEngine];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeLogs(logs: readonly any[]): ChainLog[] {
  return logs
    .filter((l) => l.eventName && WANTED.has(l.eventName) && l.blockNumber !== null)
    .map((l) => ({
      key: `${l.transactionHash}-${l.logIndex}`,
      eventName: l.eventName as EventName,
      args: l.args ?? {},
      blockNumber: l.blockNumber as bigint,
      logIndex: Number(l.logIndex),
      txHash: l.transactionHash as Hex,
      address: l.address as Address,
    }))
    .sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1));
}

/** Full history since the deploy block (oldest first), plus block timestamps (unix s). */
export async function loadHistory(
  client: PublicClient,
  d: Deployment,
): Promise<{ logs: ChainLog[]; blockTimes: Record<string, number> }> {
  const raw = await client.getLogs({
    address: cascadeAddresses(d),
    events: CASCADE_EVENTS,
    fromBlock: BigInt(d.deployBlock),
    toBlock: "latest",
  });
  const logs = normalizeLogs(raw);
  const blocks = [...new Set(logs.map((l) => l.blockNumber))];
  const times = await Promise.all(blocks.map((b) => client.getBlock({ blockNumber: b }).then((x) => Number(x.timestamp))));
  return { logs, blockTimes: Object.fromEntries(blocks.map((b, i) => [b.toString(), times[i]])) };
}

/** Logs mentioning commitment `id` (as the indexed `id` arg of engine events). */
export function logsForCommitment(logs: ChainLog[], id: number): ChainLog[] {
  return logs.filter((l) => l.args.id !== undefined && Number(l.args.id) === id);
}
