import { CASCADE_CHAINS, CHAIN_IDS, getDeployment, getSeed, hasDeployment, type ChainName } from "@cascade/shared";
import { defineChain, type Chain } from "viem";

// NEXT_PUBLIC_* must be referenced literally so Next can inline them.
const chainEnv = process.env.NEXT_PUBLIC_CHAIN ?? "anvil";
export const CHAIN_NAME: ChainName = chainEnv === "sepolia" ? "sepolia" : "anvil";
export const CHAIN_ID = CHAIN_IDS[CHAIN_NAME];
export const IS_ANVIL = CHAIN_NAME === "anvil";

export const RPC_URL =
  (IS_ANVIL ? process.env.NEXT_PUBLIC_ANVIL_RPC_URL : process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL) ||
  CASCADE_CHAINS[CHAIN_NAME].rpcUrls.default.http[0];

/** The single chain this build talks to, with our RPC as default (the Anvil demo connectors use it too). */
export const CHAIN: Chain = defineChain({
  ...CASCADE_CHAINS[CHAIN_NAME],
  rpcUrls: { default: { http: [RPC_URL] } },
});

export const ADAPTER_URL = process.env.NEXT_PUBLIC_ADAPTER_URL || "http://localhost:8787";
export const WALLETCONNECT_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "";

export const DEPLOYMENT = hasDeployment(CHAIN_ID) ? getDeployment(CHAIN_ID) : undefined;
export const SEED = getSeed(CHAIN_ID);

/** Polling cadence: Anvil mines instantly, Sepolia every ~12 s. */
export const POLL_MS = IS_ANVIL ? 1_000 : 4_000;
/** Delay between cascade animation steps (dominoes). */
export const STEP_MS = 700;
