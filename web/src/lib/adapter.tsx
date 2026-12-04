"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Hex } from "viem";
import { ADAPTER_URL } from "./env";

/** Mirrors adapter/src/events.ts StageEvent (streamed over SSE). */
export interface StageEvent {
  id: number;
  ts: number;
  stage: "received" | "signed" | "tx_pending" | "confirmed" | "error";
  source: "github" | "simulate";
  sourceId: Hex;
  deliveryId?: string;
  projectId?: string;
  repo?: string;
  version?: string;
  evidenceURI?: string;
  eventId?: Hex;
  txHash?: Hex;
  blockNumber?: string;
  triggered?: string[];
  message?: string;
}

interface AdapterEvents {
  events: StageEvent[];
  connected: boolean;
}

const AdapterContext = createContext<AdapterEvents>({ events: [], connected: false });

/** Parse untrusted SSE data without allowing malformed payloads to break the event stream. */
export function parseStageEvent(data: string): StageEvent | undefined {
  try {
    const value: unknown = JSON.parse(data);
    if (!value || typeof value !== "object") return undefined;
    const event = value as Partial<StageEvent>;
    const validStages: StageEvent["stage"][] = ["received", "signed", "tx_pending", "confirmed", "error"];
    const validSources: StageEvent["source"][] = ["github", "simulate"];
    if (
      !Number.isSafeInteger(event.id) ||
      typeof event.ts !== "number" ||
      !Number.isFinite(event.ts) ||
      !validStages.includes(event.stage as StageEvent["stage"]) ||
      !validSources.includes(event.source as StageEvent["source"]) ||
      typeof event.sourceId !== "string" ||
      !/^0x[0-9a-fA-F]+$/.test(event.sourceId)
    ) return undefined;
    return event as StageEvent;
  } catch {
    return undefined;
  }
}

/** One SSE connection to the adapter for the whole app; EventSource reconnects on its own. */
export function AdapterEventsProvider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState<StageEvent[]>([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const es = new EventSource(`${ADAPTER_URL}/events`);
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener("stage", (msg) => {
      const e = parseStageEvent((msg as MessageEvent).data);
      if (!e) return;
      setEvents((prev) => (prev.some((p) => p.id === e.id && p.ts === e.ts) ? prev : [...prev, e].slice(-200)));
    });
    return () => es.close();
  }, []);

  const value = useMemo(() => ({ events, connected }), [events, connected]);
  return <AdapterContext.Provider value={value}>{children}</AdapterContext.Provider>;
}

export function useAdapterEvents(): AdapterEvents {
  return useContext(AdapterContext);
}
