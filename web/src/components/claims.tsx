"use client";

import { ClaimStatus, State, commitmentEngineAbi } from "@cascade/shared";
import { useState } from "react";
import { useAccount, useReadContract, useWriteContract } from "wagmi";
import { useCascade } from "@/lib/cascade";
import { CLAIM_STATUS, formatDate, projectById } from "@/lib/format";
import { parsePrUrl, usePrStatus } from "@/lib/github";
import { isMaintainerOf, type Claim, type Commitment } from "@/lib/snapshot";
import { useTxFlow } from "@/lib/tx";
import { Icon } from "./icons";
import { TxStatus } from "./TxStatus";
import { AddressText, Button, Pill, inputCls, type PillTone } from "./ui";

const PR_STATE: Record<string, { label: string; tone: PillTone }> = {
  open: { label: "Open", tone: "green" },
  draft: { label: "Draft", tone: "neutral" },
  merged: { label: "Merged", tone: "purple" },
  closed: { label: "Closed", tone: "red" },
  not_found: { label: "Not found", tone: "red" },
};

/** Live GitHub status of a claim's pull request. */
export function PrBadge({ url }: { url: string }) {
  const { data, isLoading, error } = usePrStatus(url);
  if (!parsePrUrl(url)) return <span className="text-xs text-zinc-400">Not a GitHub pull request</span>;
  if (isLoading) return <span className="text-xs text-zinc-400">Checking PR…</span>;
  if (error || !data) return <span className="text-xs text-zinc-400">PR status unavailable</span>;
  const s = PR_STATE[data.state];
  return (
    <Pill tone={s.tone} title={data.title}>
      <Icon name="pr" className="h-3 w-3" />
      {s.label}
    </Pill>
  );
}

/** Contributor: submit a pull request URL as a claim (claimant = connected wallet). */
export function ClaimForm({ c }: { c: Commitment }) {
  const { address } = useAccount();
  const { deployment } = useCascade();
  const { writeContractAsync } = useWriteContract();
  const tx = useTxFlow();
  const [prUrl, setPrUrl] = useState("");
  const valid = !!parsePrUrl(prUrl);

  async function submit() {
    const r = await tx.run("Submit claim", () =>
      writeContractAsync({
        address: deployment.commitmentEngine,
        abi: commitmentEngineAbi,
        functionName: "submitClaim",
        args: [BigInt(c.id), prUrl.trim()],
      }),
    );
    if (r) setPrUrl("");
  }

  return (
    <div className="space-y-2">
      <label htmlFor={`pr-${c.id}`} className="block text-[13px] font-medium text-zinc-700">
        Pull request
      </label>
      <div className="flex gap-2">
        <input
          id={`pr-${c.id}`}
          className={inputCls}
          placeholder="https://github.com/org/repo/pull/42"
          value={prUrl}
          onChange={(e) => setPrUrl(e.target.value)}
        />
        <Button disabled={!address || !valid || tx.busy} onClick={submit}>
          Submit claim
        </Button>
      </div>
      {!address ? (
        <p className="text-xs text-zinc-500">Connect the wallet that should receive the payout.</p>
      ) : prUrl && !valid ? (
        <p className="text-xs text-amber-700">Use a GitHub pull request URL, e.g. …/pull/42</p>
      ) : (
        <p className="text-xs text-zinc-500">The payout goes to the connected wallet once maintainers approve.</p>
      )}
      <TxStatus tx={tx} />
    </div>
  );
}

/** One claim, reviewed like a pull request: PR link and status, approvals, approve/reject for the owner's maintainers. */
export function ClaimRow({ c, claim }: { c: Commitment; claim: Claim }) {
  const { address } = useAccount();
  const { snapshot, deployment, displayState } = useCascade();
  const { writeContractAsync } = useWriteContract();
  const tx = useTxFlow();
  const owner = projectById(snapshot, c.ownerProject);
  const isMaint = isMaintainerOf(owner, address);
  const { data: alreadyApproved } = useReadContract({
    address: deployment.commitmentEngine,
    abi: commitmentEngineAbi,
    functionName: "hasApproved",
    args: address ? [BigInt(c.id), BigInt(claim.idx), address] : undefined,
    query: { enabled: !!address && isMaint },
  });

  const pending = claim.status === ClaimStatus.PENDING;
  const canAct = isMaint && pending && displayState(c.id) === State.CLAIMED && address?.toLowerCase() !== claim.claimant.toLowerCase();
  const status = CLAIM_STATUS[claim.status];
  const needed = c.condition.approvalsRequired;

  const call = (fn: "approveClaim" | "rejectClaim", label: string) =>
    tx.run(label, () =>
      writeContractAsync({
        address: deployment.commitmentEngine,
        abi: commitmentEngineAbi,
        functionName: fn,
        args: [BigInt(c.id), BigInt(claim.idx)],
      }),
    );

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[13px] text-zinc-500">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
            <Icon name="user" className="h-3.5 w-3.5" />
          </span>
          <AddressText address={claim.claimant} you={address} />
          <span>·</span>
          <span>{formatDate(claim.submittedAt)}</span>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <a href={claim.prUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-sm font-medium text-zinc-900 hover:text-blue-600 hover:underline">
          {claim.prUrl.replace(/^https:\/\/github\.com\//, "")}
        </a>
        <PrBadge url={claim.prUrl} />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <div className="flex gap-0.5">
            {Array.from({ length: Math.max(needed, 1) }, (_, i) => (
              <span key={i} className={`h-1.5 w-5 rounded-full ${i < claim.approvals ? "bg-emerald-500" : "bg-zinc-200"}`} />
            ))}
          </div>
          {claim.approvals} of {needed} approval{needed === 1 ? "" : "s"}
        </div>
        {canAct && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={tx.busy} onClick={() => call("rejectClaim", "Reject claim")}>
              Reject
            </Button>
            <Button variant="success" size="sm" disabled={tx.busy || !!alreadyApproved} onClick={() => call("approveClaim", "Approve claim")}>
              <Icon name="check" className="h-3.5 w-3.5" />
              {alreadyApproved ? "Approved by you" : claim.approvals + 1 >= needed ? "Approve and release" : "Approve"}
            </Button>
          </div>
        )}
      </div>
      {tx.phase !== "idle" && (
        <div className="mt-3">
          <TxStatus tx={tx} />
        </div>
      )}
    </li>
  );
}
