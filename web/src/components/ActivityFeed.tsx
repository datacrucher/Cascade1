"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useMemo } from "react";
import { useAdapterEvents, type StageEvent } from "@/lib/adapter";
import { useCascade } from "@/lib/cascade";
import { clockTime, commitmentLabel, evidenceLabel, formatUsdc, isHttpUrl, projectById, shortAddr } from "@/lib/format";
import type { ChainLog } from "@/lib/history";
import type { Snapshot } from "@/lib/snapshot";
import { Icon, type IconName } from "./icons";
import { ExternalLink, TxLink } from "./ui";

type Tone = "critical" | "trigger" | "success" | "claim" | "info" | "error" | "adapter";

interface FeedItem {
  key: string;
  ts: number;
  tone: Tone;
  icon: IconName;
  title: string;
  detail?: string;
  txHash?: string;
  links?: { href: string; label: string }[];
}

const TONE: Record<Tone, string> = {
  critical: "bg-red-50 text-red-600 ring-red-100",
  trigger: "bg-amber-50 text-amber-600 ring-amber-100",
  claim: "bg-blue-50 text-blue-600 ring-blue-100",
  success: "bg-emerald-50 text-emerald-600 ring-emerald-100",
  info: "bg-zinc-50 text-zinc-500 ring-zinc-200",
  error: "bg-red-50 text-red-600 ring-red-100",
  adapter: "bg-zinc-50 text-zinc-600 ring-zinc-200",
};

function adapterItem(e: StageEvent, s?: Snapshot): FeedItem {
  const project = e.projectId ? (projectById(s, Number(e.projectId))?.name ?? `project #${e.projectId}`) : "";
  const evidence = isHttpUrl(e.evidenceURI) ? [{ href: e.evidenceURI!, label: "Release" }] : [];
  const base = { key: `adapter-${e.id}-${e.ts}`, ts: e.ts, txHash: e.txHash };
  switch (e.stage) {
    case "received":
      return {
        ...base,
        tone: "adapter",
        icon: e.source === "github" ? "github" : "wrench",
        title: e.source === "github" ? "Release webhook received" : "Simulated release received",
        detail: [project, e.version].filter(Boolean).join(" · "),
        links: evidence,
      };
    case "signed":
      return { ...base, tone: "adapter", icon: "pen", title: "Attestation signed", detail: "EIP-712, attester key" };
    case "tx_pending":
      return { ...base, tone: "adapter", icon: "clock", title: "Attestation submitted", detail: "Waiting for the next block" };
    case "confirmed":
      return {
        ...base,
        tone: "adapter",
        icon: "box",
        title: "Attestation confirmed",
        detail: e.triggered?.length
          ? `Triggered ${e.triggered.map((id) => commitmentLabel(s, Number(id))).join(", ")}`
          : "No commitments triggered",
      };
    case "error":
      return { ...base, tone: "error", icon: "alert", title: "Adapter error", detail: e.message };
  }
}

function chainItem(l: ChainLog, s: Snapshot | undefined, ts: number): FeedItem {
  const a = l.args;
  const label = a.id !== undefined ? commitmentLabel(s, Number(a.id)) : "";
  const base = { key: l.key, ts, txHash: l.txHash };
  switch (l.eventName) {
    case "EventAttested": {
      const p = projectById(s, Number(a.projectId))?.name ?? `project #${a.projectId}`;
      return {
        ...base,
        tone: "critical",
        icon: "alert",
        title: `Critical release attested for ${p}`,
        detail: isHttpUrl(a.evidenceURI) ? undefined : evidenceLabel(String(a.evidenceURI)),
        links: isHttpUrl(a.evidenceURI) ? [{ href: a.evidenceURI, label: "Evidence" }] : [],
      };
    }
    case "CommitmentCreated":
      return { ...base, tone: "info", icon: "lock", title: `${label} created`, detail: `${formatUsdc(a.amount)} escrowed` };
    case "CommitmentTriggered":
      return {
        ...base,
        tone: "trigger",
        icon: "activity",
        title: `${label} triggered`,
        detail: Number(a.depth) === 0 ? "By upstream event" : `By cascade, depth ${a.depth}`,
      };
    case "ClaimSubmitted":
      return {
        ...base,
        tone: "claim",
        icon: "pr",
        title: `Claim submitted on ${label}`,
        detail: `By ${shortAddr(a.claimant)}`,
        links: isHttpUrl(a.prUrl) ? [{ href: a.prUrl, label: "Pull request" }] : [],
      };
    case "ClaimApproved":
      return { ...base, tone: "claim", icon: "check", title: `Claim on ${label} approved`, detail: `By ${shortAddr(a.maintainer)}` };
    case "ClaimRejected":
      return { ...base, tone: "info", icon: "x", title: `Claim on ${label} rejected`, detail: `By ${shortAddr(a.maintainer)}` };
    case "CommitmentExecuted":
      return {
        ...base,
        tone: "success",
        icon: "send",
        title: `${label} paid ${formatUsdc(a.amount)}`,
        detail: `To ${shortAddr(a.recipient)}${Number(a.depth) > 0 ? ` · cascade depth ${a.depth}` : ""}`,
      };
    case "CommitmentRefunded":
      return { ...base, tone: "info", icon: "refund", title: `${label} refunded`, detail: formatUsdc(a.amount) };
    case "ProjectRegistered":
      return { ...base, tone: "info", icon: "folder", title: `Project registered: ${a.name}` };
    case "DependencyAdded": {
      const up = projectById(s, Number(a.upstream))?.name ?? `#${a.upstream}`;
      const down = projectById(s, Number(a.downstream))?.name ?? `#${a.downstream}`;
      return { ...base, tone: "info", icon: "link", title: `${down} now depends on ${up}` };
    }
  }
}

/** Adapter stages (SSE) merged with on-chain events, newest first. */
function useActivityItems(limit: number): FeedItem[] {
  const { history, snapshot, queuedKeys, playedAt } = useCascade();
  const { events } = useAdapterEvents();
  return useMemo(() => {
    const chain = (history?.logs ?? [])
      .filter((l) => !queuedKeys.has(l.key)) // hold back until the cascade animation reaches it
      .map((l, i) => {
        const blockTs = history?.blockTimes[l.blockNumber.toString()];
        const ts = playedAt[l.key] ?? (blockTs ? blockTs * 1000 + l.logIndex : i);
        return chainItem(l, snapshot, ts);
      });
    const adapter = events.map((e) => adapterItem(e, snapshot));
    return [...chain, ...adapter].sort((a, b) => b.ts - a.ts).slice(0, limit);
  }, [history, snapshot, queuedKeys, playedAt, events, limit]);
}

export function ActivityList({ variant = "compact", limit = 60 }: { variant?: "compact" | "full"; limit?: number }) {
  const items = useActivityItems(limit);
  if (!items.length) return <p className="px-5 py-8 text-center text-sm text-zinc-500">No activity yet.</p>;

  return (
    <ul aria-label="Recent project activity" className={variant === "full" ? "divide-y divide-zinc-100" : "space-y-px py-1"}>
      <AnimatePresence initial={false}>
        {items.map((it) => (
          <motion.li
            key={it.key}
            layout="position"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className={variant === "full" ? "flex items-start gap-4 px-5 py-3" : "flex items-start gap-3 px-4 py-2"}
          >
            {variant === "full" && <span className="w-16 shrink-0 pt-1 font-mono text-xs text-zinc-400">{clockTime(it.ts)}</span>}
            <span aria-hidden="true" className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ${TONE[it.tone]}`}>
              <Icon name={it.icon} className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium leading-5 text-zinc-900">{it.title}</div>
              {it.detail && <div className="truncate text-xs leading-5 text-zinc-500">{it.detail}</div>}
              {(it.txHash || it.links?.length || variant === "compact") && (
                <div className="flex flex-wrap items-center gap-x-3 text-xs leading-5">
                  {variant === "compact" && <span className="text-zinc-400">{clockTime(it.ts)}</span>}
                  <TxLink hash={it.txHash} />
                  {it.links?.map((lk) => (
                    <ExternalLink key={lk.href} href={lk.href}>
                      {lk.label}
                    </ExternalLink>
                  ))}
                </div>
              )}
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

export function AdapterStatus() {
  const { connected } = useAdapterEvents();
  return (
    <span role="status" aria-live="polite" className={`flex items-center gap-1.5 text-xs ${connected ? "text-emerald-700" : "text-zinc-500"}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-500" : "bg-zinc-300"}`} />
      {connected ? "Live" : "Adapter offline"}
    </span>
  );
}
