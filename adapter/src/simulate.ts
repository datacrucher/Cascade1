import { Severity } from "@cascade/shared";
import { Hono } from "hono";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { simulatedAttestation } from "./normalize";
import type { Pipeline } from "./pipeline";
import type { RepoResolver } from "./registry";
import { describeError } from "./relayer";

export interface SimulateDeps {
  demoSecret?: string;
  resolver: RepoResolver;
  pipeline: Pipeline;
  /** Used when the request names no project (seeded Library A). */
  defaultProjectId: bigint;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function parseSeverity(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3) return v;
  if (typeof v === "string" && v.toUpperCase() in Severity) return Severity[v.toUpperCase() as keyof typeof Severity];
  throw new Error("severity must be LOW|MEDIUM|HIGH|CRITICAL or 0..3");
}

/**
 * POST /simulate (header `x-demo-secret`), body (all optional): { projectId, version, severity }
 * Demo fallback. Builds a CRITICAL_RELEASE attestation labelled `simulated://` and sends it through the
 * exact same pipeline (attester signature → relayer → EventOracle) as real GitHub webhooks.
 * Waits for confirmation and returns the tx hash + triggered commitment ids.
 */
export function simulateRoutes(deps: SimulateDeps): Hono {
  const app = new Hono();

  app.post("/", async (c) => {
    if (!deps.demoSecret) return c.json({ ok: false, error: "simulate disabled: set DEMO_SECRET" }, 503);
    const provided = c.req.header("x-demo-secret") ?? "";
    if (!safeEqual(provided, deps.demoSecret)) return c.json({ ok: false, error: "invalid x-demo-secret" }, 401);

    let body: { projectId?: unknown; version?: unknown; severity?: unknown } = {};
    const raw = await c.req.text();
    if (raw.trim()) {
      try {
        body = JSON.parse(raw);
      } catch {
        return c.json({ ok: false, error: "body is not JSON" }, 400);
      }
    }

    let projectId: bigint;
    let severity: number | undefined;
    try {
      projectId = body.projectId === undefined ? deps.defaultProjectId : BigInt(body.projectId as string | number);
      severity = parseSeverity(body.severity);
    } catch (err) {
      return c.json({ ok: false, error: (err as Error).message }, 400);
    }
    if (body.version !== undefined && (typeof body.version !== "string" || body.version.length > 100)) {
      return c.json({ ok: false, error: "version must be a short string" }, 400);
    }

    try {
      const count = await deps.resolver.projectCount();
      if (projectId < 1n || projectId > count) {
        return c.json({ ok: false, error: `unknown projectId ${projectId} (registry has ${count})` }, 400);
      }
    } catch (err) {
      return c.json({ ok: false, error: `registry lookup failed: ${describeError(err)}` }, 502);
    }

    const attestation = simulatedAttestation({
      projectId,
      version: body.version as string | undefined,
      severity,
      nonce: randomUUID(),
    });
    try {
      const r = await deps.pipeline.submit(attestation, { source: "simulate" });
      return c.json({
        ok: true,
        projectId: projectId.toString(),
        evidenceURI: attestation.evidenceURI,
        sourceId: attestation.sourceId,
        eventId: r.eventId,
        txHash: r.txHash,
        blockNumber: r.blockNumber.toString(),
        triggered: r.triggered.map(String),
      });
    } catch (err) {
      return c.json({ ok: false, error: describeError(err) }, 502);
    }
  });

  return app;
}
