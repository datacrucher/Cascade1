"use client";

import { State, mockUsdcAbi } from "@cascade/shared";
import Link from "next/link";
import { useAccount, useReadContract } from "wagmi";
import { ClaimForm } from "@/components/claims";
import { Icon } from "@/components/icons";
import { Card, CardHeader, EmptyState, Page, PageHeader, Pill, StateBadge } from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { CLAIM_STATUS, commitmentLabel, describeRule, formatUsdc, projectById, repoPath, timeLeft } from "@/lib/format";

export default function BountiesPage() {
  const { address } = useAccount();
  const { snapshot, displayState, deployment } = useCascade();
  const { data: balance } = useReadContract({
    address: deployment.mockUSDC,
    abi: mockUsdcAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 3_000 },
  });

  const me = address?.toLowerCase();
  const open =
    snapshot?.commitments.filter((c) => {
      const s = displayState(c.id);
      return c.condition.requiresClaim && (s === State.TRIGGERED || s === State.CLAIMED);
    }) ?? [];
  const mine = snapshot?.commitments.flatMap((c) => c.claims.filter((cl) => me && cl.claimant.toLowerCase() === me).map((cl) => ({ c, cl }))) ?? [];
  const earned = snapshot?.commitments.filter((c) => me && c.executedRecipient?.toLowerCase() === me) ?? [];
  const earnedTotal = earned.reduce((s, c) => s + c.amount, 0n);

  return (
    <Page>
      <PageHeader
        title="Bounties"
        description="Commitments that have been triggered and pay for an approved fix. Submit your pull request as a claim."
        actions={
          <div className="flex items-center gap-2 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-[13px] shadow-xs">
            <Icon name="wallet" className="h-4 w-4 text-zinc-400" />
            <span className="text-zinc-500">Balance</span>
            <span className="font-medium tabular-nums">{address ? formatUsdc(balance ?? 0n) : "Not connected"}</span>
          </div>
        }
      />

      <div className="space-y-4">
        {!open.length && (
          <Card>
            <EmptyState
              title="No open bounties"
              body="A bounty opens here as soon as a signed upstream event triggers a commitment."
            />
          </Card>
        )}
        {open.map((c) => {
          const owner = projectById(snapshot, c.ownerProject);
          const rule = describeRule(snapshot, c);
          return (
            <Card key={c.id}>
              <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/commitments/${c.id}`} className="text-[15px] font-semibold text-zinc-900 hover:underline">
                      {commitmentLabel(snapshot, c.id)}
                    </Link>
                    <span className="text-sm text-zinc-500">{owner?.name}</span>
                    <StateBadge state={displayState(c.id)} />
                  </div>
                  <p className="mt-1 text-[13px] text-zinc-600">{rule.when}.</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
                    {owner && (
                      <a href={owner.repoUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-zinc-900">
                        <Icon name="github" className="h-3.5 w-3.5" />
                        {repoPath(owner.repoUrl)}
                      </a>
                    )}
                    <span className="flex items-center gap-1">
                      <Icon name="clock" className="h-3.5 w-3.5" />
                      {timeLeft(c.condition.deadline)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Icon name="pr" className="h-3.5 w-3.5" />
                      {c.claims.length} claim{c.claims.length === 1 ? "" : "s"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Icon name="check" className="h-3.5 w-3.5" />
                      {c.condition.approvalsRequired} approval{c.condition.approvalsRequired === 1 ? "" : "s"} needed
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xl font-semibold tracking-tight tabular-nums">{formatUsdc(c.amount)}</div>
                  <div className="text-xs text-zinc-500">Bounty</div>
                </div>
              </div>
              <div className="border-t border-zinc-200 bg-zinc-50/60 px-5 py-4">
                <ClaimForm c={c} />
              </div>
            </Card>
          );
        })}
      </div>

      {address && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Your claims" />
            {mine.length ? (
              <ul className="divide-y divide-zinc-100 text-sm">
                {mine.map(({ c, cl }) => (
                  <li key={`${c.id}-${cl.idx}`} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <Link href={`/commitments/${c.id}`} className="font-medium hover:underline">
                        {commitmentLabel(snapshot, c.id)}
                      </Link>
                      <div className="truncate text-xs text-zinc-500">{cl.prUrl.replace(/^https:\/\/github\.com\//, "")}</div>
                    </div>
                    <Pill tone={CLAIM_STATUS[cl.status].tone}>{CLAIM_STATUS[cl.status].label}</Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No claims submitted" />
            )}
          </Card>
          <Card>
            <CardHeader title="Payouts" actions={earned.length ? <span className="text-sm font-medium tabular-nums">{formatUsdc(earnedTotal)}</span> : undefined} />
            {earned.length ? (
              <ul className="divide-y divide-zinc-100 text-sm">
                {earned.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <Link href={`/commitments/${c.id}`} className="font-medium hover:underline">
                        {commitmentLabel(snapshot, c.id)}
                      </Link>
                      <span className="text-zinc-500"> · {projectById(snapshot, c.ownerProject)?.name}</span>
                      {c.depth > 0 && <div className="text-xs text-zinc-500">Via cascade (depth {c.depth})</div>}
                    </div>
                    <span className="font-medium text-emerald-700 tabular-nums">+{formatUsdc(c.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No payouts yet" />
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}
