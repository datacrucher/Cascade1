import { getDeployment, isAnvilDevAddress, type ChainName, type Deployment, CHAIN_IDS } from "@cascade/shared";
import type { Hex } from "viem";
import { privateKeyToAddress } from "viem/accounts";

// Anvil's PUBLIC dev keys: only ever used as fallbacks when CHAIN=anvil (mirrors contracts/script/CascadeScript.sol).
const ANVIL_ATTESTER: Hex = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"; // #1
const ANVIL_RELAYER: Hex = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"; // #2
const ANVIL_DEMO_SECRET = "anvil-demo";

export interface Config {
  chain: ChainName;
  chainId: number;
  rpcUrl: string;
  port: number;
  corsOrigins: string[];
  attesterKey: Hex;
  relayerKey: Hex;
  /** undefined → POST /webhooks/github answers 503 */
  webhookSecret?: string;
  /** undefined → POST /simulate answers 503 */
  demoSecret?: string;
  deployment: Deployment;
}

type Env = Record<string, string | undefined>;

/** Minimum length for secrets guarding a public (non-Anvil) adapter. */
const MIN_SECRET_LEN = 16;

/** Trimmed value, or undefined when empty or still an `.env.example` placeholder like `<your-key>`. */
function setting(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t && !/^<.*>$/.test(t) ? t : undefined;
}

function hexKey(env: Env, name: string, anvilDefault: Hex, isAnvil: boolean): Hex {
  const v = setting(env[name]);
  if (!v) {
    if (isAnvil) return anvilDefault;
    throw new Error(`${name} is required when CHAIN=sepolia`);
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new Error(`${name} must be a 0x-prefixed 32-byte hex private key`);
  if (!isAnvil && isAnvilDevAddress(privateKeyToAddress(v as Hex))) {
    throw new Error(`${name} is one of Anvil's PUBLIC dev keys: never use it off Anvil (generate one with \`cast wallet new\`)`);
  }
  return v as Hex;
}

function secret(env: Env, name: string, isAnvil: boolean): string | undefined {
  const v = setting(env[name]);
  if (v && !isAnvil && v.length < MIN_SECRET_LEN) {
    throw new Error(`${name} must be at least ${MIN_SECRET_LEN} characters off Anvil (try \`openssl rand -hex 24\`)`);
  }
  return v;
}

/** Fully env-driven config. Throws with a readable message on anything invalid. */
export function loadConfig(env: Env = process.env, deploymentFor: (chainId: number) => Deployment = getDeployment): Config {
  const chain = (env.CHAIN ?? "anvil") as ChainName;
  if (chain !== "anvil" && chain !== "sepolia") throw new Error(`CHAIN must be anvil|sepolia, got "${chain}"`);
  const isAnvil = chain === "anvil";
  const chainId = CHAIN_IDS[chain];

  const rpcUrl = isAnvil ? (setting(env.ANVIL_RPC_URL) ?? "http://127.0.0.1:8545") : setting(env.SEPOLIA_RPC_URL);
  if (!rpcUrl || rpcUrl.includes("<")) throw new Error("SEPOLIA_RPC_URL is required when CHAIN=sepolia (replace the placeholder)");

  const attesterKey = hexKey(env, "ATTESTER_PRIVATE_KEY", ANVIL_ATTESTER, isAnvil);
  const relayerKey = hexKey(env, "RELAYER_PRIVATE_KEY", ANVIL_RELAYER, isAnvil);
  if (attesterKey.toLowerCase() === relayerKey.toLowerCase()) {
    throw new Error("ATTESTER_PRIVATE_KEY and RELAYER_PRIVATE_KEY must be different keys");
  }

  return {
    chain,
    chainId,
    rpcUrl,
    port: Number(env.ADAPTER_PORT ?? env.PORT ?? 8787),
    corsOrigins: (env.CORS_ORIGINS ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean),
    attesterKey,
    relayerKey,
    webhookSecret: secret(env, "GITHUB_WEBHOOK_SECRET", isAnvil),
    demoSecret: secret(env, "DEMO_SECRET", isAnvil) ?? (isAnvil ? ANVIL_DEMO_SECRET : undefined),
    deployment: deploymentFor(chainId),
  };
}
