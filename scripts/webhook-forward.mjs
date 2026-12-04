#!/usr/bin/env node
// Local webhook delivery: forwards your smee.io channel to the adapter's /webhooks/github.
// Usage: pnpm webhook:forward   (SMEE_URL in the root .env; create a channel at https://smee.io/new)
// smee re-serialises the JSON body, which still matches GitHub's signature as long as the webhook's
// content type is application/json. If deliveries fail with 401, use a tunnel or the hosted adapter
// instead (docs/RUNBOOK.md §4).
import { spawnSync } from "node:child_process";
import { loadRootEnv, root } from "./load-env.mjs";

loadRootEnv();
const url = process.env.SMEE_URL?.trim();
if (!url || !/^https:\/\/smee\.io\/\w+$/.test(url)) {
  console.error("SMEE_URL is not set to a https://smee.io/<channel> URL in .env (create one at https://smee.io/new)");
  process.exit(1);
}
const target = `http://localhost:${process.env.ADAPTER_PORT ?? 8787}/webhooks/github`;
console.log(`[webhook] ${url} → ${target}`);
const r = spawnSync("pnpm", ["exec", "smee", "--url", url, "--target", target], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(r.status ?? 1);
