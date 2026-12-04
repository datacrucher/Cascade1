"use client";

import type { TxState } from "@/lib/tx";
import { Icon, Spinner } from "./icons";
import { TxLink } from "./ui";

const STEP_TEXT = {
  signing: "Waiting for wallet signature",
  pending: "Submitted, waiting for confirmation",
  confirmed: "Confirmed",
} as const;

/** One transaction's progress: signing → pending (explorer link) → confirmed. Renders nothing while idle. */
export function TxStatus({ tx }: { tx: TxState }) {
  if (tx.phase === "idle") return null;

  if (tx.phase === "error") {
    return (
      <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px]">
        <Icon name="alert" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
        <div className="min-w-0 flex-1">
          <div className="font-medium text-red-800">{tx.label} failed</div>
          <div className="break-words text-red-700">{tx.error}</div>
        </div>
        <TxLink hash={tx.hash} />
      </div>
    );
  }

  const done = tx.phase === "confirmed";
  const progress = tx.phase === "signing" ? 1 : tx.phase === "pending" ? 2 : 3;
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-[13px]">
      <div className="flex items-center gap-2">
        {done ? <Icon name="check" className="h-3.5 w-3.5 text-emerald-600" /> : <Spinner className="h-3.5 w-3.5 text-zinc-500" />}
        <span className="font-medium text-zinc-800">{tx.label}</span>
        <span className="ml-auto">
          <TxLink hash={tx.hash} />
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="flex flex-1 gap-1">
          {[1, 2, 3].map((i) => (
            <span
              key={i}
              className={`h-1 flex-1 rounded-full transition-colors ${i <= progress ? (done ? "bg-emerald-500" : "bg-zinc-800") : "bg-zinc-200"}`}
            />
          ))}
        </div>
        <span className={`text-xs ${done ? "text-emerald-700" : "text-zinc-500"}`}>{STEP_TEXT[tx.phase]}</span>
      </div>
    </div>
  );
}
