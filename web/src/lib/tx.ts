"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Hex, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";

export type TxPhase = "idle" | "signing" | "pending" | "confirmed" | "error";
export interface TxState {
  phase: TxPhase;
  label?: string;
  hash?: Hex;
  error?: string;
}

/** Short, human error text: custom error name for reverts, "Rejected in wallet" for user rejections. */
export function txErrorMessage(err: unknown): string {
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return "Rejected in wallet";
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      return `Contract reverted: ${revert.data?.errorName ?? revert.reason ?? "unknown reason"}`;
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Drives the Sepolia-friendly UX for one transaction: signing → pending (hash known) → confirmed.
 * `send` should call writeContractAsync and return the hash.
 */
export function useTxFlow() {
  const client = usePublicClient() as PublicClient | undefined;
  const qc = useQueryClient();
  const [state, setState] = useState<TxState>({ phase: "idle" });

  const run = useCallback(
    async (label: string, send: () => Promise<Hex>) => {
      if (!client) {
        setState({ phase: "error", label, error: "Wallet network is not ready. Please reconnect and try again." });
        return undefined;
      }
      setState({ phase: "signing", label });
      let hash: Hex | undefined;
      try {
        hash = await send();
        setState({ phase: "pending", label, hash });
        const receipt = await client.waitForTransactionReceipt({ hash, timeout: 180_000 });
        if (receipt.status !== "success") throw new Error("Transaction reverted on-chain");
        setState({ phase: "confirmed", label, hash });
        void qc.invalidateQueries();
        return receipt;
      } catch (err) {
        setState({ phase: "error", label, hash, error: txErrorMessage(err) });
        return undefined;
      }
    },
    [client, qc],
  );

  const reset = useCallback(() => setState({ phase: "idle" }), []);
  return { ...state, busy: state.phase === "signing" || state.phase === "pending", run, reset };
}
