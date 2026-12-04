import { describe, expect, it, vi } from "vitest";
import type { Hex } from "viem";
import { createEventBus } from "../src/events";
import { createPipeline } from "../src/pipeline";
import { createSigner } from "../src/signer";
import type { Relayer } from "../src/relayer";
import { DEMO_SECRET, fixtureRaw, postWebhook, testApp } from "./helpers";

const simulate = (app: ReturnType<typeof testApp>["app"], body?: unknown, secret: string | null = DEMO_SECRET) =>
  app.request("/simulate", {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret === null ? {} : { "x-demo-secret": secret }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("POST /simulate", () => {
  it("requires the demo secret", async () => {
    const { app, calls } = testApp();
    expect((await simulate(app, {}, null)).status).toBe(401);
    expect((await simulate(app, {}, "nope")).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("is disabled without DEMO_SECRET", async () => {
    const { app } = testApp({ demoSecret: undefined });
    expect((await simulate(app, {})).status).toBe(503);
  });

  it("builds a simulated:// CRITICAL_RELEASE for the default project and returns the tx", async () => {
    const { app, calls } = testApp();
    const res = await simulate(app);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, projectId: "1", txHash: "0xabc", triggered: ["1"] });
    expect(calls).toHaveLength(1);
    expect(calls[0].ctx.source).toBe("simulate");
    expect(calls[0].a.evidenceURI).toMatch(/^simulated:\/\/project\/1\//);
  });

  it("validates projectId and severity", async () => {
    const { app } = testApp();
    expect((await simulate(app, { projectId: 99 })).status).toBe(400);
    expect((await simulate(app, { projectId: 0 })).status).toBe(400);
    expect((await simulate(app, { severity: "EXTREME" })).status).toBe(400);
    expect((await simulate(app, { projectId: 2, severity: "HIGH", version: "v3-critical" })).status).toBe(200);
  });
});

describe("one code path for webhook and simulate", () => {
  it("both routes go through the same pipeline: attester signs, relayer submits", async () => {
    const signer = createSigner("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", 31337, "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0");
    const submit = vi.fn<Relayer["submit"]>(async (_a, _sigs, onPending) => {
      onPending?.("0x1111111111111111111111111111111111111111111111111111111111111111" as Hex);
      return { txHash: "0x11" as Hex, blockNumber: 1n, eventId: "0x22" as Hex, triggered: [1n] };
    });
    const bus = createEventBus();
    const pipeline = createPipeline({ signer, relayer: { address: "0x0000000000000000000000000000000000000001", submit }, bus });
    const { app } = testApp({ pipeline, bus });

    expect((await simulate(app)).status).toBe(200);
    expect((await postWebhook(app, fixtureRaw, { delivery: "x" })).status).toBe(202);
    await new Promise((r) => setTimeout(r, 10));

    expect(submit).toHaveBeenCalledTimes(2);
    for (const [a, sigs] of submit.mock.calls) {
      expect(sigs).toHaveLength(1);
      expect(sigs[0]).toBe(await signer.sign(a)); // signed by the attester, exactly as on-chain expects
    }
    const stages = bus.recent().map((e) => `${e.source}:${e.stage}`);
    expect(stages).toEqual([
      "simulate:received",
      "simulate:signed",
      "simulate:tx_pending",
      "simulate:confirmed",
      "github:received",
      "github:signed",
      "github:tx_pending",
      "github:confirmed",
    ]);
  });

  it("streams an error stage when relaying fails", async () => {
    const signer = createSigner("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", 31337, "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0");
    const bus = createEventBus();
    const pipeline = createPipeline({
      signer,
      relayer: { address: "0x0000000000000000000000000000000000000001", submit: async () => Promise.reject(new Error("boom")) },
      bus,
    });
    const { app } = testApp({ pipeline, bus });
    const res = await simulate(app);
    expect(res.status).toBe(502);
    expect(bus.recent().at(-1)).toMatchObject({ stage: "error", message: "boom" });
  });
});

describe("GET /events (SSE)", () => {
  it("replays buffered stages as SSE `stage` events", async () => {
    const bus = createEventBus();
    bus.emit({ stage: "received", source: "simulate", sourceId: "0xaa" });
    const { app } = testApp({ bus });
    const res = await app.request("/events");
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain("event: stage");
    expect(text).toContain('"stage":"received"');
    await reader.cancel();
  });
});
