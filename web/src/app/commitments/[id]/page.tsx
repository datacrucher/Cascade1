"use client";

import { ClaimStatus, State, TriggerKind, commitmentEngineAbi } from "@cascade/shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { useAccount, useWriteContract } from "wagmi";
import { ClaimForm, ClaimRow } from "@/components/claims";
import { Icon, type IconName } from "@/components/icons";
import { TxStatus } from "@/components/TxStatus";
import {
  AddressText,
  Button,
  Card,
  CardHeader,
  DescList,
  DescRow,
  EmptyState,
  ExternalLink,
  Page,
  PageHeader,
  StateBadge,
  TxLink,
} from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { commitmentLabel, commitmentType, describeRule, evidenceLabel, formatDate, formatUsdc, projectById, repoPath, timeLeft } from "@/lib/format";
import { logsForCommitment, type ChainLog } from "@/lib/history";
import { isLive, type Commitment } from "@/lib/snapshot";
import { useTxFlow } from "@/lib/tx";

export default function CommitmentPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { address } = useAccount();
  const { snapshot, history, displayState, deployment, loading } = useCascade();
  const { writeContractAsync } = useWriteContract();
  const refundTx = useTxFlow();

  const c = snapshot?.commitments.find((x) => x.id === id);
  if (loading) return <Page><p className="text-sm text-zinc-500">Loading…</p></Page>;
  if (!c)
    return (
      <Page>
        <Card>
          <EmptyState title={`Commitment #${id} doesn't exist`} body={<Link href="/commitments" className="text-blue-600 hover:underline">Back to commitments</Link>} />
        </Card>
      </Page>
    );

  const label = commitmentLabel(snapshot, c.id);
  const owner = projectById(snapshot, c.ownerProject);
  const state = displayState(c.id);
  const rule = describeRule(snapshot, c);
  const logs = history ? logsForCommitment(history.logs, c.id) : [];
  const canClaim = c.condition.requiresClaim && (state === State.TRIGGERED || state === State.CLAIMED);
  const canRefund = state === State.EXPIRED && address?.toLowerCase() === c.funder.toLowerCase();
  const triggerLog = logs.find((l) => l.eventName === "CommitmentTriggered");
  const triggerEvent = triggerLog && history?.logs.find((l) => l.eventName === "EventAttested" && l.args.eventId === triggerLog.args.cause);
  const watchers = snapshot?.commitments.filter((x) => x.trigger.kind === TriggerKind.COMMITMENT_EXECUTED && x.trigger.sourceCommitmentId === c.id) ?? [];

  return (
    <Page>
      <PageHeader
        crumbs={[{ href: "/commitments", label: "Commitments" }, { label }]}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {label}
            <span className="text-base font-normal text-zinc-500">{commitmentType(c)}</span>
            <StateBadge state={state} />
          </span>
        }
        description={
          <>
            Owned by {owner?.name} · created {formatDate(c.createdAt)} by <AddressText address={c.funder} you={address} />
          </>
        }
      />

      <Card className="mb-6 px-5 py-4">
        <Lifecycle c={c} state={state} />
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Rule" />
            <dl className="divide-y divide-zinc-100 text-sm">
              <RuleRow tag="When">{rule.when.replace(/^When /, "")}</RuleRow>
              <RuleRow tag="If">{rule.cond.replace(/^if /, "")}</RuleRow>
              <RuleRow tag="Then">{rule.then.replace(/^then /, "").replace(/\.$/, "")}</RuleRow>
            </dl>
          </Card>

          {c.condition.requiresClaim && (
            <Card>
              <CardHeader
                title={`Claims${c.claims.length ? ` (${c.claims.length})` : ""}`}
                description={canClaim ? "Submit the pull request that fixes the migration." : undefined}
              />
              {canClaim && (
                <div className="border-b border-zinc-200 bg-zinc-50/60 px-5 py-4">
                  <ClaimForm c={c} />
                </div>
              )}
              {c.claims.length ? (
                <ul className="divide-y divide-zinc-100">
                  {[...c.claims].reverse().map((cl) => (
                    <ClaimRow key={cl.idx} c={c} claim={cl} />
                  ))}
                </ul>
              ) : (
                <EmptyState
                  title="No claims yet"
                  body={state === State.ACTIVE ? "Claims open once an upstream event triggers this commitment." : "Be the first to submit a fix."}
                />
              )}
            </Card>
          )}

          <Card>
            <CardHeader title="History" />
            {logs.length ? (
              <ol className="px-5 py-4">
                {logs.map((l, i) => (
                  <HistoryItem key={l.key} log={l} last={i === logs.length - 1 && state !== State.EXPIRED} blockTime={history?.blockTimes[l.blockNumber.toString()]} />
                ))}
                {state === State.EXPIRED && (
                  <HistoryRow icon="clock" tone="bg-zinc-100 text-zinc-500" title="Expired" detail="Deadline passed without a payout. The funder can refund the escrow." last />
                )}
              </ol>
            ) : (
              <EmptyState title="No events yet" />
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <div className="border-b border-zinc-200 px-5 py-4">
              <div className="text-[13px] text-zinc-500">{state === State.EXECUTED ? "Paid out" : state === State.REFUNDED ? "Refunded" : "In escrow"}</div>
              <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{formatUsdc(c.amount)}</div>
            </div>
            <div className="px-5 py-1">
              <DescList>
                <DescRow term="Owner">
                  {owner ? (
                    <ExternalLink href={owner.repoUrl} className="text-[13px]">
                      {repoPath(owner.repoUrl)}
                    </ExternalLink>
                  ) : (
                    "–"
                  )}
                </DescRow>
                <DescRow term="Funder">
                  <AddressText address={c.funder} you={address} />
                </DescRow>
                {c.condition.requiresClaim && (
                  <DescRow term="Approvals">
                    {c.condition.approvalsRequired} of {owner?.maintainers.length ?? "?"} maintainers
                  </DescRow>
                )}
                <DescRow term="Deadline">
                  <div>{formatDate(c.condition.deadline)}</div>
                  {state !== undefined && isLive(state) && <div className="text-xs text-zinc-500">{timeLeft(c.condition.deadline)}</div>}
                </DescRow>
                {triggerEvent && (
                  <DescRow term="Triggered by">
                    {/^https?:/.test(triggerEvent.args.evidenceURI) ? (
                      <ExternalLink href={triggerEvent.args.evidenceURI} className="text-[13px]">
                        Release
                      </ExternalLink>
                    ) : (
                      <span className="break-words text-[13px] text-zinc-600" title={triggerEvent.args.evidenceURI}>
                        {evidenceLabel(triggerEvent.args.evidenceURI)}
                      </span>
                    )}
                  </DescRow>
                )}
                {c.executedRecipient && (
                  <DescRow term="Paid to">
                    <AddressText address={c.executedRecipient} you={address} />
                  </DescRow>
                )}
                {state === State.EXECUTED && <DescRow term="Cascade depth">{c.depth}</DescRow>}
              </DescList>
            </div>
            {canRefund && (
              <div className="space-y-2 border-t border-zinc-200 px-5 py-4">
                <Button
                  variant="secondary"
                  className="w-full"
                  disabled={refundTx.busy}
                  onClick={() =>
                    refundTx.run("Refund escrow", () =>
                      writeContractAsync({ address: deployment.commitmentEngine, abi: commitmentEngineAbi, functionName: "refund", args: [BigInt(c.id)] }),
                    )
                  }
                >
                  <Icon name="refund" className="h-4 w-4" />
                  Refund {formatUsdc(c.amount)}
                </Button>
                <TxStatus tx={refundTx} />
              </div>
            )}
          </Card>

          {(c.trigger.kind === TriggerKind.COMMITMENT_EXECUTED || watchers.length > 0) && (
            <Card>
              <CardHeader title="Cascade" description="Linked commitments run in the same transaction." />
              <ul className="divide-y divide-zinc-100 text-[13px]">
                {c.trigger.kind === TriggerKind.COMMITMENT_EXECUTED && (
                  <CascadeLink id={c.trigger.sourceCommitmentId} relation="Runs after" />
                )}
                {watchers.map((w) => (
                  <CascadeLink key={w.id} id={w.id} relation="Triggers" />
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </Page>
  );
}

/** Funded → Triggered → (Claim submitted → Approved →) Paid, with Expired / Refunded as terminal states. */
function Lifecycle({ c, state }: { c: Commitment; state?: number }) {
  const steps = c.condition.requiresClaim ? ["Funded", "Triggered", "Claim submitted", "Approved", "Paid"] : ["Funded", "Triggered", "Paid"];
  const last = steps.length - 1;
  // Index of the last completed step: "Funded" is complete as soon as the commitment exists.
  let reached = 0;
  if (state === State.EXECUTED) reached = last;
  else if (state === State.CLAIMED) reached = c.claims.some((cl) => cl.status === ClaimStatus.APPROVED) ? 3 : 2;
  else if (state === State.TRIGGERED) reached = 1;
  else if (state === State.EXPIRED || state === State.REFUNDED) reached = c.triggeredAt > 0 ? (c.claims.length && last > 2 ? 2 : 1) : 0;
  const ended = state === State.EXPIRED || state === State.REFUNDED;
  const all = ended ? [...steps.slice(0, reached + 1), state === State.EXPIRED ? "Expired" : "Refunded"] : steps;

  return (
    <ol className="flex items-center">
      {all.map((s, i) => {
        const terminal = ended && i === all.length - 1;
        const done = !terminal && i <= reached;
        const current = !ended && state !== State.EXECUTED && i === reached + 1;
        return (
          <li key={s} className={`flex items-center ${i < all.length - 1 ? "flex-1" : ""}`}>
            <div className="flex items-center gap-2">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                  terminal
                    ? "bg-zinc-200 text-zinc-600"
                    : done
                      ? "bg-emerald-600 text-white"
                      : current
                        ? "bg-white text-zinc-900 ring-2 ring-zinc-900"
                        : "bg-zinc-100 text-zinc-400"
                }`}
              >
                {terminal ? <Icon name="x" className="h-3 w-3" /> : done ? <Icon name="check" className="h-3 w-3" /> : i + 1}
              </span>
              <span className={`whitespace-nowrap text-[13px] ${done || current || terminal ? "font-medium text-zinc-900" : "text-zinc-400"}`}>{s}</span>
            </div>
            {i < all.length - 1 && <span className={`mx-3 h-px flex-1 ${i < reached ? "bg-emerald-500" : "bg-zinc-200"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

function RuleRow({ tag, children }: { tag: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_1fr] gap-3 px-5 py-3">
      <dt className="pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{tag}</dt>
      <dd className="text-zinc-800">{children}</dd>
    </div>
  );
}

function CascadeLink({ id, relation }: { id: number; relation: string }) {
  const { snapshot, displayState } = useCascade();
  const c = snapshot?.commitments.find((x) => x.id === id);
  return (
    <li>
      <Link href={`/commitments/${id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-zinc-50">
        <span>
          <span className="text-zinc-500">{relation} </span>
          <span className="font-medium text-zinc-900">{commitmentLabel(snapshot, id)}</span>
          {c && <span className="text-zinc-500"> · {projectById(snapshot, c.ownerProject)?.name}</span>}
        </span>
        <StateBadge state={displayState(id)} />
      </Link>
    </li>
  );
}

function HistoryRow({
  icon,
  tone,
  title,
  detail,
  meta,
  last,
}: {
  icon: IconName;
  tone: string;
  title: string;
  detail?: ReactNode;
  meta?: ReactNode;
  last?: boolean;
}) {
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {!last && <span className="absolute left-3 top-7 bottom-0 w-px bg-zinc-200" />}
      <span className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${tone}`}>
        <Icon name={icon} className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="text-[13px] font-medium text-zinc-900">{title}</div>
        {detail && <div className="text-[13px] text-zinc-500">{detail}</div>}
        {meta && <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-zinc-400">{meta}</div>}
      </div>
    </li>
  );
}

function HistoryItem({ log, blockTime, last }: { log: ChainLog; blockTime?: number; last: boolean }) {
  const { history } = useCascade();
  const a = log.args;
  const meta = (
    <>
      {blockTime && <span>{formatDate(blockTime)}</span>}
      <TxLink hash={log.txHash} />
    </>
  );
  const row = (icon: IconName, tone: string, title: string, detail?: ReactNode) => (
    <HistoryRow icon={icon} tone={tone} title={title} detail={detail} meta={meta} last={last} />
  );

  switch (log.eventName) {
    case "CommitmentCreated":
      return row("lock", "bg-zinc-100 text-zinc-600", "Funded", `${formatUsdc(a.amount)} deposited into escrow`);
    case "CommitmentTriggered": {
      const ev = history?.logs.find((l) => l.eventName === "EventAttested" && l.args.eventId === a.cause);
      const detail = ev ? (
        /^https?:/.test(ev.args.evidenceURI) ? (
          <>
            By a signed upstream event · <ExternalLink href={ev.args.evidenceURI}>release</ExternalLink>
          </>
        ) : (
          `By a signed upstream event · ${evidenceLabel(ev.args.evidenceURI)}`
        )
      ) : (
        `By a cascade, depth ${a.depth}`
      );
      return row("activity", "bg-amber-50 text-amber-600", "Triggered", detail);
    }
    case "ClaimSubmitted":
      return row("pr", "bg-blue-50 text-blue-600", "Claim submitted", `Claim #${Number(a.claimIdx) + 1}`);
    case "ClaimApproved":
      return row("check", "bg-blue-50 text-blue-600", "Claim approved", `Claim #${Number(a.claimIdx) + 1}`);
    case "ClaimRejected":
      return row("x", "bg-zinc-100 text-zinc-500", "Claim rejected", `Claim #${Number(a.claimIdx) + 1}`);
    case "CommitmentExecuted":
      return row(
        "send",
        "bg-emerald-50 text-emerald-600",
        "Paid",
        `${formatUsdc(a.amount)} released${Number(a.depth) > 0 ? ` · cascade depth ${a.depth}` : ""}`,
      );
    case "CommitmentRefunded":
      return row("refund", "bg-zinc-100 text-zinc-500", "Refunded", formatUsdc(a.amount));
    default:
      return row("box", "bg-zinc-100 text-zinc-500", String(log.eventName));
  }
}
