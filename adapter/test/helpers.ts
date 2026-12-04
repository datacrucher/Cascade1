import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EventAttestation } from "@cascade/shared";
import { createApp } from "../src/app";
import { createEventBus } from "../src/events";
import type { Pipeline, SubmitContext } from "../src/pipeline";
import type { RepoResolver } from "../src/registry";
import { normalizeRepoUrl } from "../src/normalize";

export const WEBHOOK_SECRET = "test-webhook-secret";
export const DEMO_SECRET = "test-demo-secret";

export const fixtureRaw = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "release-published.json"), "utf8");
export const fixture = () => JSON.parse(fixtureRaw);

/** GitHub's X-Hub-Signature-256: "sha256=" + hex(HMAC-SHA256(secret, rawBody)). */
export function githubSignature(body: string, secret = WEBHOOK_SECRET): string {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

/** Records every submission instead of touching a chain. */
export function fakePipeline() {
  const calls: { a: EventAttestation; ctx: SubmitContext }[] = [];
  const pipeline: Pipeline = {
    async submit(a, ctx) {
      calls.push({ a, ctx });
      return { txHash: "0xabc", blockNumber: 7n, eventId: "0xdef", triggered: [1n] };
    },
  };
  return { pipeline, calls };
}

export function fakeResolver(repos: Record<string, bigint> = { "https://github.com/cascade-demo/library-a": 1n }): RepoResolver {
  const map = new Map(Object.entries(repos).map(([k, v]) => [normalizeRepoUrl(k), v]));
  return {
    resolve: async (url) => map.get(normalizeRepoUrl(url)),
    projectCount: async () => BigInt(map.size + 2),
  };
}

export function testApp(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  const fp = fakePipeline();
  const app = createApp({
    corsOrigins: ["http://localhost:3000"],
    bus: createEventBus(),
    pipeline: fp.pipeline,
    resolver: fakeResolver(),
    webhookSecret: WEBHOOK_SECRET,
    demoSecret: DEMO_SECRET,
    defaultProjectId: 1n,
    ...overrides,
  });
  return { app, calls: fp.calls };
}

export function postWebhook(
  app: ReturnType<typeof createApp>,
  body: string,
  opts: { event?: string; delivery?: string; signature?: string | null } = {},
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-github-event": opts.event ?? "release",
    "x-github-delivery": opts.delivery ?? "72d3162e-cc78-11e3-81ab-4c9367dc0958",
  };
  if (opts.signature !== null) headers["x-hub-signature-256"] = opts.signature ?? githubSignature(body);
  return app.request("/webhooks/github", { method: "POST", headers, body });
}
