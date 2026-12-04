#!/usr/bin/env node
// Cross-platform wrapper around `forge script` (no bash needed on Windows).
// Usage: node scripts/forge-script.mjs <Deploy|Seed|Scenario> [anvil|sepolia] [--step projects|b|c] [forge flags...]
// Chain defaults to $CHAIN from the root .env (or "anvil").
//
// SIGNER (root .env) picks who signs Deploy / Seed transactions:
//   key (default)  role private keys from .env
//   browser        MetaMask: forge opens a local page (http://localhost:9545) where you connect the wallet and
//                  approve each transaction. Needs only role ADDRESSES in .env. One account per run, so the
//                  seed runs in steps: projects (deployer), b (B maintainer), c (C maintainer).
//   unlocked       Anvil only: Anvil's unlocked dev accounts sign, so the same steps run without a wallet.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadRootEnv, root } from "./load-env.mjs";

loadRootEnv();

const USAGE = "usage: node scripts/forge-script.mjs <Deploy|Seed|Scenario> [anvil|sepolia] [--step projects|b|c] [forge flags...]";
const CHAINS = ["anvil", "sepolia"];
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

// Role variables that are blank or still an .env.example `<placeholder>` count as unset (forge would fail to parse them).
for (const k of Object.keys(process.env)) {
  if (!/_(PRIVATE_KEY|ADDRESS)$|^B_MAINTAINER_2$/.test(k)) continue;
  const v = process.env[k].trim();
  if (!v || v.includes("<")) delete process.env[k];
}

// Extra flags pass straight to forge, e.g. `pnpm deploy:sepolia --resume` (verify later).
const [name, ...rest] = process.argv.slice(2);
if (!name) fail(USAGE);
let chainArg;
let step;
const extra = [];
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a === "--step") step = rest[++i] ?? "";
  else if (!chainArg && CHAINS.includes(a) && !rest[i - 1]?.startsWith("-")) chainArg = a;
  else extra.push(a);
}
const chain = chainArg ?? process.env.CHAIN ?? "anvil";
if (!CHAINS.includes(chain)) fail(`unknown chain "${chain}" (expected anvil|sepolia)`);

const scriptPath = join(root, "contracts", "script", `${name}.s.sol`);
if (!existsSync(scriptPath)) fail(`contracts/script/${name}.s.sol does not exist.`);

const rpc = chain === "sepolia" ? process.env.SEPOLIA_RPC_URL : process.env.ANVIL_RPC_URL ?? "http://127.0.0.1:8545";
if (!rpc || rpc.includes("<")) fail("SEPOLIA_RPC_URL is not set in .env (or still has the placeholder)");

// ── Seed step + signer ───────────────────────────────────────────────────────
if (step !== undefined) {
  if (name !== "Seed") fail("--step applies to Seed only");
  if (!["projects", "b", "c"].includes(step)) fail(`--step must be projects, b or c (got "${step}")`);
  process.env.SEED_STEP = step;
}

const signer = (process.env.SIGNER ?? "").trim() || "key";
if (!["key", "browser", "unlocked"].includes(signer)) fail(`SIGNER must be key, browser or unlocked (got "${signer}")`);
if (signer === "unlocked" && chain !== "anvil") fail("SIGNER=unlocked works only on Anvil. Use SIGNER=browser to sign with MetaMask.");

// Anvil dev accounts 0, 3, 5: the same defaults the scripts use on chain 31337.
const ROLES = {
  DEPLOYER: { label: "deployer", anvil: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" },
  B_MAINTAINER: { label: "Project B maintainer", anvil: "0x90F79bf6EB2c4f870365E785982E1f101E93b906" },
  C_MAINTAINER: { label: "Project C maintainer", anvil: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc" },
};

let walletRole;
if (signer !== "key" && name !== "Scenario") {
  if (name === "Deploy") walletRole = "DEPLOYER";
  else if (name === "Seed") {
    if (!step) fail(`SIGNER=${signer} signs as one account per run, so seed in steps:\n  pnpm seed:projects   (deployer)\n  pnpm seed:b          (Project B maintainer)\n  pnpm seed:c          (Project C maintainer)`);
    walletRole = { projects: "DEPLOYER", b: "B_MAINTAINER", c: "C_MAINTAINER" }[step];
  }
}

// ── forge args ───────────────────────────────────────────────────────────────
// --slow: wait for each receipt before sending the next tx. Scripts mix senders whose txs depend on each
// other (e.g. registerProject by the deployer, then addDependency by a maintainer), which must not reorder.
const args = ["script", `script/${name}.s.sol:${name}`, "--rpc-url", rpc, "--broadcast", "--slow", "-vv"];

if (walletRole) {
  const role = ROLES[walletRole];
  const addr = process.env[`${walletRole}_ADDRESS`] ?? (chain === "anvil" ? role.anvil : undefined);
  if (!addr) fail(`Set ${walletRole}_ADDRESS in .env: the ${role.label}'s MetaMask account.`);
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) fail(`${walletRole}_ADDRESS is not a 0x-prefixed 20-byte address`);
  args.push(signer === "browser" ? "--browser" : "--unlocked", "--sender", addr);
  if (signer === "unlocked") console.log(`▶ Signing as the ${role.label} ${addr} (Anvil unlocked account)`);
  else {
    const port = process.env.BROWSER_WALLET_PORT?.trim() || "9545";
    if (port !== "9545") args.push("--browser-port", port);
    console.log(
      `\n▶ Sign as the ${role.label}: ${addr}\n` +
        `  forge opens http://localhost:${port}. In MetaMask select that account on ${chain === "sepolia" ? "Sepolia" : "your local network"},\n` +
        `  connect, then approve each transaction. Keep this terminal open until it finishes.\n`,
    );
  }
}

// Sepolia deploys are verified on Etherscan. VERIFY=false skips it (verify later; see docs/RUNBOOK.md).
if (chain === "sepolia" && name === "Deploy" && process.env.VERIFY !== "false") {
  const key = process.env.ETHERSCAN_API_KEY ?? "";
  if (!key || key.startsWith("<")) fail("ETHERSCAN_API_KEY is not set: needed for --verify. Set it in .env, or run with VERIFY=false.");
  args.push("--verify");
}
args.push(...extra);

const run = (cmd, cmdArgs, cwd) =>
  spawnSync(cmd, cmdArgs, { cwd, stdio: "inherit", env: process.env, shell: process.platform === "win32" }).status ?? 1;

const status = run("forge", args, join(root, "contracts"));
if (status !== 0) process.exit(status);

// Keep shared/ (ABIs + addresses index) in sync with what was just deployed / seeded.
process.exit(run("node", [join(root, "scripts", "sync-shared.mjs")], root));
