"use client";

import { ClaimStatus, State, TriggerKind, type Deployment } from "@cascade/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { CHAIN_ID, POLL_MS, STEP_MS } from "./env";
import { CASCADE_EVENTS, cascadeAddresses, loadHistory, normalizeLogs, type ChainLog } from "./history";
import { loadSnapshot, type Snapshot } from "./snapshot";

export type PulseTone = "critical" | "trigger" | "claim" | "success" | "info";
export interface Pulse {
  n: number;
  tone: PulseTone;
}

interface CascadeContextValue {
  deployment: Deployment;
  snapshot?: Snapshot;
  snapshotError?: Error | null;
  loading: boolean;
  history?: { logs: ChainLog[]; blockTimes: Record<string, number> };
  /** State to DISPLAY for a commitment (lags the chain while a cascade animation is playing). */
  displayState(id: number): number | undefined;
  /** projectId → latest pulse (node glow). */
  pulses: Record<number, Pulse>;
  /** edgeId → true while particles should flow. */
  activeEdges: Record<string, boolean>;
  /** Live logs waiting to be animated (hidden from the feed until played). */
  queuedKeys: Set<string>;
  /** log key → ms timestamp when it was played live. */
  playedAt: Record<string, number>;
  refresh(): void;
}

const CascadeContext = createContext<CascadeContextValue | null>(null);

export function useCascade(): CascadeContextValue {
  const ctx = useContext(CascadeContext);
  if (!ctx) throw new Error("useCascade must be used inside <CascadeProvider>");
  return ctx;
}

export const depEdgeId = (upstream: number, downstream: number) => `dep-${upstream}-${downstream}`;
export const watchEdgeId = (sourceOwner: number, owner: number) => `watch-${sourceOwner}-${owner}`;

/** State a commitment was in BEFORE `log` (derived from the event itself, so it is race-free). */
function priorState(log: ChainLog, snap?: Snapshot): number {
  const id = Number(log.args.id);
  const c = snap?.commitments.find((x) => x.id === id);
  switch (log.eventName) {
    case "CommitmentCreated":
    case "CommitmentTriggered":
      return State.ACTIVE;
    case "ClaimSubmitted": {
      const idx = Number(log.args.claimIdx);
      const otherPending = c?.claims.some((cl) => cl.idx < idx && cl.status === ClaimStatus.PENDING);
      return otherPending ? State.CLAIMED : State.TRIGGERED;
    }
    case "ClaimApproved":
    case "ClaimRejected":
      return State.CLAIMED;
    case "CommitmentExecuted":
      return c?.condition.requiresClaim ? State.CLAIMED : State.TRIGGERED;
    case "CommitmentRefunded":
      return c && c.triggeredAt > 0 ? State.TRIGGERED : State.ACTIVE;
    default:
      return State.ACTIVE;
  }
}

export function CascadeProvider({ deployment, children }: { deployment: Deployment; children: ReactNode }) {
  const client = usePublicClient() as PublicClient | undefined;
  const qc = useQueryClient();

  const snapshotQ = useQuery({
    queryKey: ["snapshot", CHAIN_ID],
    queryFn: () => loadSnapshot(client!, deployment),
    enabled: !!client,
    refetchInterval: 15_000,
  });
  const historyQ = useQuery({
    queryKey: ["history", CHAIN_ID],
    queryFn: () => loadHistory(client!, deployment),
    enabled: !!client,
    refetchInterval: 30_000,
  });

  const snapRef = useRef<Snapshot | undefined>(undefined);
  snapRef.current = snapshotQ.data;

  // ── cascade player ────────────────────────────────────────────────────────
  const queueRef = useRef<ChainLog[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxBlockRef = useRef<bigint>(0n);
  const [queuedKeys, setQueuedKeys] = useState<Set<string>>(new Set());
  const [overrides, setOverrides] = useState<Record<number, number>>({});
  const [pulses, setPulses] = useState<Record<number, Pulse>>({});
  const [activeEdges, setActiveEdges] = useState<Record<string, boolean>>({});
  const [playedAt, setPlayedAt] = useState<Record<string, number>>({});

  const pulse = useCallback((projectId: number, tone: PulseTone) => {
    setPulses((p) => ({ ...p, [projectId]: { n: (p[projectId]?.n ?? 0) + 1, tone } }));
  }, []);

  const flowEdge = useCallback((edgeId: string) => {
    setActiveEdges((e) => ({ ...e, [edgeId]: true }));
    setTimeout(() => setActiveEdges((e) => ({ ...e, [edgeId]: false })), 2_400);
  }, []);

  const applyStep = useCallback(
    (log: ChainLog) => {
      const snap = snapRef.current;
      const id = log.args.id !== undefined ? Number(log.args.id) : undefined;
      const c = id !== undefined ? snap?.commitments.find((x) => x.id === id) : undefined;
      const owner = log.eventName === "CommitmentCreated" ? Number(log.args.ownerProject) : c?.ownerProject;
      const set = (s: number) => id !== undefined && setOverrides((o) => ({ ...o, [id]: s }));

      switch (log.eventName) {
        case "EventAttested":
          pulse(Number(log.args.projectId), "critical");
          break;
        case "CommitmentCreated":
          set(State.ACTIVE);
          if (owner) pulse(owner, "info");
          break;
        case "CommitmentTriggered":
          set(State.TRIGGERED);
          if (owner) pulse(owner, "trigger");
          if (c && c.trigger.kind === TriggerKind.UPSTREAM_EVENT) flowEdge(depEdgeId(c.trigger.projectId, c.ownerProject));
          if (c && c.trigger.kind === TriggerKind.COMMITMENT_EXECUTED) {
            const src = snap?.commitments.find((x) => x.id === c.trigger.sourceCommitmentId);
            if (src) flowEdge(watchEdgeId(src.ownerProject, c.ownerProject));
          }
          break;
        case "ClaimSubmitted":
          set(State.CLAIMED);
          if (owner) pulse(owner, "claim");
          break;
        case "ClaimApproved":
          if (owner) pulse(owner, "claim");
          break;
        case "ClaimRejected":
          // State may stay CLAIMED (other pending claims) or revert to TRIGGERED: defer to the snapshot.
          if (id !== undefined)
            setOverrides((o) => {
              const rest = { ...o };
              delete rest[id];
              return rest;
            });
          break;
        case "CommitmentExecuted":
          set(State.EXECUTED);
          if (owner) pulse(owner, "success");
          break;
        case "CommitmentRefunded":
          set(State.REFUNDED);
          if (owner) pulse(owner, "info");
          break;
      }
      setPlayedAt((p) => ({ ...p, [log.key]: Date.now() }));
    },
    [pulse, flowEdge],
  );

  const step = useCallback(() => {
    const next = queueRef.current.shift();
    if (next) {
      applyStep(next);
      setQueuedKeys(new Set(queueRef.current.map((l) => l.key)));
    }
    timerRef.current = queueRef.current.length ? setTimeout(step, STEP_MS) : null;
  }, [applyStep]);

  const enqueue = useCallback(
    (logs: ChainLog[]) => {
      const snap = snapRef.current;
      setOverrides((o) => {
        const next = { ...o };
        for (const l of logs) {
          if (l.args.id === undefined || l.eventName === "EventAttested") continue;
          const id = Number(l.args.id);
          if (next[id] === undefined) next[id] = priorState(l, snap);
        }
        return next;
      });
      for (const l of logs) if (l.blockNumber > maxBlockRef.current) maxBlockRef.current = l.blockNumber;
      queueRef.current.push(...logs);
      setQueuedKeys(new Set(queueRef.current.map((l) => l.key)));
      if (!timerRef.current) timerRef.current = setTimeout(step, 150);
    },
    [step],
  );

  // Once the animation has finished AND the snapshot has caught up, hand display back to the chain state.
  useEffect(() => {
    if (queuedKeys.size || !Object.keys(overrides).length) return;
    const snapBlock = snapshotQ.data?.blockNumber ?? 0n;
    if (snapBlock < maxBlockRef.current) {
      void qc.invalidateQueries({ queryKey: ["snapshot", CHAIN_ID] });
      return;
    }
    const t = setTimeout(() => setOverrides({}), 1_500);
    return () => clearTimeout(t);
  }, [queuedKeys, overrides, snapshotQ.data, qc]);

  // ── single live watcher over registry + oracle + engine (keeps logs in on-chain order) ──
  useEffect(() => {
    if (!client) return;
    const unwatch = client.watchEvent({
      address: cascadeAddresses(deployment),
      events: CASCADE_EVENTS,
      pollingInterval: POLL_MS,
      onLogs: (raw) => {
        const logs = normalizeLogs(raw);
        if (!logs.length) return;
        enqueue(logs);
        void qc.invalidateQueries({ queryKey: ["snapshot", CHAIN_ID] });
        void qc.invalidateQueries({ queryKey: ["history", CHAIN_ID] });
      },
      onError: (err) => console.warn("[cascade] watcher error", err.message),
    });
    return () => unwatch();
  }, [client, deployment, enqueue, qc]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const value = useMemo<CascadeContextValue>(
    () => ({
      deployment,
      snapshot: snapshotQ.data,
      snapshotError: snapshotQ.error,
      loading: snapshotQ.isLoading,
      history: historyQ.data,
      displayState: (id) => overrides[id] ?? snapshotQ.data?.commitments.find((c) => c.id === id)?.state,
      pulses,
      activeEdges,
      queuedKeys,
      playedAt,
      refresh: () => {
        void qc.invalidateQueries({ queryKey: ["snapshot", CHAIN_ID] });
        void qc.invalidateQueries({ queryKey: ["history", CHAIN_ID] });
      },
    }),
    [deployment, snapshotQ.data, snapshotQ.error, snapshotQ.isLoading, historyQ.data, overrides, pulses, activeEdges, queuedKeys, playedAt, qc],
  );

  return <CascadeContext.Provider value={value}>{children}</CascadeContext.Provider>;
}
