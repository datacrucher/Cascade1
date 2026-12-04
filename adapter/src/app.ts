import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import type { EventBus, StageEvent } from "./events";
import type { Pipeline } from "./pipeline";
import type { RepoResolver } from "./registry";
import { simulateRoutes } from "./simulate";
import { DeliveryDedupe, webhookRoutes } from "./webhook";

export interface AppDeps {
  corsOrigins: string[];
  bus: EventBus;
  pipeline: Pipeline;
  resolver: RepoResolver;
  webhookSecret?: string;
  demoSecret?: string;
  defaultProjectId: bigint;
  dedupe?: DeliveryDedupe;
  /** Live status for GET /health (chain reachability, attester registered, …). */
  health?: () => Promise<Record<string, unknown>>;
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();

  app.use("*", cors({ origin: deps.corsOrigins, allowHeaders: ["content-type", "x-demo-secret"] }));

  app.get("/health", async (c) => {
    const status = deps.health ? await deps.health() : {};
    const ok = status.ok !== false;
    return c.json(
      {
        ok,
        service: "cascade-adapter",
        webhook: deps.webhookSecret ? "enabled" : "disabled (GITHUB_WEBHOOK_SECRET unset)",
        simulate: deps.demoSecret ? "enabled" : "disabled (DEMO_SECRET unset)",
        ...status,
      },
      ok ? 200 : 503,
    );
  });

  // Server-Sent Events: replays recent stages, then streams new ones. Event name: "stage".
  app.get("/events", (c) =>
    streamSSE(c, async (stream) => {
      const send = (e: StageEvent) => stream.writeSSE({ id: String(e.id), event: "stage", data: JSON.stringify(e) });
      for (const e of deps.bus.recent()) await send(e);

      let open = true;
      const unsubscribe = deps.bus.subscribe((e) => void send(e).catch(() => undefined));
      stream.onAbort(() => {
        open = false;
        unsubscribe();
      });
      while (open) {
        await stream.sleep(15_000);
        if (open) await stream.write(": keepalive\n\n").catch(() => undefined);
      }
    }),
  );

  app.route("/webhooks", webhookRoutes(deps));
  app.route("/simulate", simulateRoutes(deps));
  return app;
}
