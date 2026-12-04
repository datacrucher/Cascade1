import { commitmentEngineAbi, eventOracleAbi, type EventAttestation } from "@cascade/shared";
import { BaseError, ContractFunctionRevertedError, parseEventLogs, type Address, type Hex } from "viem";
import type { Clients } from "./chain";

export interface RelayResult {
  txHash: Hex;
  blockNumber: bigint;
  eventId?: Hex;
  /** Commitment ids triggered in this tx (CommitmentTriggered logs). */
  triggered: bigint[];
}

export interface Relayer {
  address: Address;
  /** Submit `attest(a, sigs)`. Calls `onPending(hash)` as soon as the tx is broadcast. */
  submit(a: EventAttestation, sigs: Hex[], onPending?: (hash: Hex) => void): Promise<RelayResult>;
}

/** Turns viem errors into a short, human message (custom error name if the contract reverted). */
export function describeError(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName ?? revert.reason ?? "reverted";
      const args = revert.data?.args?.length ? `(${revert.data.args.map(String).join(", ")})` : "";
      return `contract reverted: ${name}${args}`;
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Relayer: simulates first (so reverts surface with a decoded reason and no gas is wasted), then sends.
 * Submissions are serialised so concurrent webhooks can't race on the relayer nonce.
 */
export function createRelayer({ publicClient, walletClient }: Clients, oracle: Address): Relayer {
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = queue.then(fn, fn);
    queue = p.catch(() => undefined);
    return p;
  };

  return {
    address: walletClient.account.address,
    submit: (a, sigs, onPending) =>
      enqueue(async () => {
        const { request } = await publicClient.simulateContract({
          address: oracle,
          abi: eventOracleAbi,
          functionName: "attest",
          args: [a, sigs],
          account: walletClient.account,
        });
        const txHash = await walletClient.writeContract(request);
        onPending?.(txHash);

        const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 180_000 });
        if (receipt.status !== "success") throw new Error(`attest tx ${txHash} reverted on-chain`);

        const logs = parseEventLogs({ abi: [...eventOracleAbi, ...commitmentEngineAbi], logs: receipt.logs });
        let eventId: Hex | undefined;
        const triggered: bigint[] = [];
        for (const log of logs) {
          if (log.eventName === "EventAttested") eventId = log.args.eventId;
          if (log.eventName === "CommitmentTriggered") triggered.push(log.args.id);
        }
        return { txHash, blockNumber: receipt.blockNumber, eventId, triggered };
      }),
  };
}
