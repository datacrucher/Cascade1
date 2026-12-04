import { describe, expect, it } from "vitest";
import { keccak256, toBytes } from "viem";
import { EventType, Severity } from "@cascade/shared";
import { fixture, fixtureRaw, githubSignature, postWebhook, testApp } from "./helpers";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("POST /webhooks/github: signature verification (Octokit)", () => {
  it("accepts a correctly signed release.published payload and submits one attestation", async () => {
    const { app, calls } = testApp();
    const res = await postWebhook(app, fixtureRaw, { delivery: "delivery-1" });
    expect(res.status).toBe(202);
    const json = await res.json();
    expect(json).toMatchObject({ ok: true, accepted: true, projectId: "1" });
    await flush();

    expect(calls).toHaveLength(1);
    const { a, ctx } = calls[0];
    expect(ctx).toEqual({ source: "github", deliveryId: "delivery-1", repo: "cascade-demo/library-a" });
    expect(a).toEqual({
      projectId: 1n,
      eventType: EventType.CRITICAL_RELEASE,
      severity: Severity.CRITICAL,
      version: "v2.0.0-critical",
      evidenceURI: "https://github.com/cascade-demo/library-a/releases/tag/v2.0.0-critical",
      sourceId: keccak256(toBytes("delivery-1")),
      timestamp: BigInt(Date.parse("2026-12-04T11:00:00Z") / 1000),
    });
    expect(json.sourceId).toBe(a.sourceId);
  });

  it("rejects a bad signature", async () => {
    const { app, calls } = testApp();
    const res = await postWebhook(app, fixtureRaw, { signature: githubSignature(fixtureRaw, "wrong-secret") });
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("rejects a missing signature", async () => {
    const { app, calls } = testApp();
    const res = await postWebhook(app, fixtureRaw, { signature: null });
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("rejects a body tampered after signing", async () => {
    const { app } = testApp();
    const sig = githubSignature(fixtureRaw);
    const tampered = fixtureRaw.replace("v2.0.0-critical", "v9.9.9-critical");
    const res = await postWebhook(app, tampered, { signature: sig });
    expect(res.status).toBe(401);
  });

  it("answers 503 when no webhook secret is configured", async () => {
    const { app } = testApp({ webhookSecret: undefined });
    expect((await postWebhook(app, fixtureRaw)).status).toBe(503);
  });
});

describe("POST /webhooks/github: filtering + dedupe", () => {
  it("answers GitHub's ping", async () => {
    const { app, calls } = testApp();
    const body = JSON.stringify({ zen: "Keep it logically awesome.", hook_id: 1 });
    const res = await postWebhook(app, body, { event: "ping" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ pong: true });
    expect(calls).toHaveLength(0);
  });

  it("ignores non-critical releases", async () => {
    const { app, calls } = testApp();
    const p = fixture();
    p.release.tag_name = "v2.0.1";
    p.release.name = "v2.0.1";
    p.release.body = "Minor fixes";
    const body = JSON.stringify(p);
    const res = await postWebhook(app, body);
    expect(res.status).toBe(200);
    expect((await res.json()).ignored).toMatch(/not a critical/);
    expect(calls).toHaveLength(0);
  });

  it("ignores other release actions and other events", async () => {
    const { app, calls } = testApp();
    const created = JSON.stringify({ ...fixture(), action: "created" });
    expect((await (await postWebhook(app, created)).json()).ignored).toBeDefined();
    expect((await (await postWebhook(app, fixtureRaw, { event: "push" })).json()).ignored).toBeDefined();
    expect(calls).toHaveLength(0);
  });

  it("ignores releases from repos that are not registered", async () => {
    const { app, calls } = testApp();
    const p = fixture();
    p.repository.html_url = "https://github.com/someone/else";
    const res = await postWebhook(app, JSON.stringify(p));
    expect((await res.json()).ignored).toMatch(/not registered/);
    expect(calls).toHaveLength(0);
  });

  it("dedupes redelivered webhooks by delivery id", async () => {
    const { app, calls } = testApp();
    expect((await postWebhook(app, fixtureRaw, { delivery: "same" })).status).toBe(202);
    const second = await postWebhook(app, fixtureRaw, { delivery: "same" });
    expect(second.status).toBe(200);
    expect((await second.json()).ignored).toBe("duplicate delivery");
    expect((await postWebhook(app, fixtureRaw, { delivery: "different" })).status).toBe(202);
    await flush();
    expect(calls.map((c) => c.ctx.deliveryId)).toEqual(["same", "different"]);
  });

  it("returns 502 (so GitHub can retry) when the registry is unreachable", async () => {
    const { app } = testApp({
      resolver: {
        resolve: async () => {
          throw new Error("ECONNREFUSED");
        },
        projectCount: async () => 0n,
      },
    });
    expect((await postWebhook(app, fixtureRaw)).status).toBe(502);
  });
});
