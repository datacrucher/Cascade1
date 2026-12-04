import type { Hex } from "viem";

/** Adapter pipeline stages streamed to the frontend activity feed over SSE. */
export type Stage = "received" | "signed" | "tx_pending" | "confirmed" | "error";
export type Source = "github" | "simulate";

export interface StageEvent {
  /** Monotonic id (SSE `id:`), lets the UI de-duplicate replayed events. */
  id: number;
  /** Unix ms */
  ts: number;
  stage: Stage;
  source: Source;
  /** Correlates all stages of one attestation. */
  sourceId: Hex;
  deliveryId?: string;
  projectId?: string;
  repo?: string;
  version?: string;
  evidenceURI?: string;
  eventId?: Hex;
  txHash?: Hex;
  blockNumber?: string;
  /** Commitment ids triggered by this event (from CommitmentTriggered logs). */
  triggered?: string[];
  message?: string;
}

export type StageInput = Omit<StageEvent, "id" | "ts">;
type Listener = (e: StageEvent) => void;

export interface EventBus {
  emit(e: StageInput): StageEvent;
  subscribe(fn: Listener): () => void;
  /** Most recent events, oldest first (replayed to new SSE clients). */
  recent(): StageEvent[];
}

export function createEventBus(bufferSize = 100): EventBus {
  const listeners = new Set<Listener>();
  const buffer: StageEvent[] = [];
  let nextId = 1;

  return {
    emit(input) {
      const e: StageEvent = { ...input, id: nextId++, ts: Date.now() };
      buffer.push(e);
      if (buffer.length > bufferSize) buffer.shift();
      const line = `[adapter] ${e.stage.padEnd(10)} ${e.source} ${e.sourceId.slice(0, 10)}…`;
      console.log(e.stage === "error" ? `${line} ${e.message ?? ""}` : e.txHash ? `${line} tx=${e.txHash}` : line);
      for (const fn of listeners) {
        try {
          fn(e);
        } catch {
          /* a broken SSE client must not break the pipeline */
        }
      }
      return e;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    recent() {
      return [...buffer];
    },
  };
}
