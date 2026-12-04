import { serve } from "@hono/node-server";
import { eventOracleAbi, getSeed, oracleDomainSeparator } from "@cascade/shared";
import { config as loadEnv } from "dotenv";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatEther } from "viem";
import { createApp } from "./app";
import { createClients } from "./chain";
import { loadConfig } from "./config";
import { createEventBus } from "./events";
import { createPipeline } from "./pipeline";
import { createRepoResolver } from "./registry";
import { createRelayer, describeError } from "./relayer";
import { createSigner } from "./signer";

// Single root .env shared with the forge scripts. Real env vars (e.g. on Railway) take precedence.
loadEnv({ path: join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".env") });

const config = loadConfig();
const { deployment } = config;
const clients = createClients(config);
const signer = createSigner(config.attesterKey, config.chainId, deployment.eventOracle);
const relayer = createRelayer(clients, deployment.eventOracle);
const bus = createEventBus();
const resolver = createRepoResolver(clients, deployment.projectRegistry);
const pipeline = createPipeline({ signer, relayer, bus });

/** Live self-checks: catches "Anvil restarted", wrong attester key, or an ABI/EIP-712 mismatch before demo time. */
async function health(): Promise<Record<string, unknown>> {
  const base = {
    chain: config.chain,
    chainId: config.chainId,
    eventOracle: deployment.eventOracle,
    commitmentEngine: deployment.commitmentEngine,
    attester: signer.address,
    relayer: relayer.address,
  };
  try {
    const { publicClient } = clients;
    const [code, isAttester, onchainDomain, balance] = await Promise.all([
      publicClient.getCode({ address: deployment.eventOracle }),
      publicClient.readContract({
        address: deployment.eventOracle,
        abi: eventOracleAbi,
        functionName: "isAttester",
        args: [signer.address],
      }),
      publicClient.readContract({ address: deployment.eventOracle, abi: eventOracleAbi, functionName: "domainSeparator" }),
      publicClient.getBalance({ address: relayer.address }),
    ]);
    const checks = {
      oracleDeployed: !!code && code !== "0x",
      attesterRegistered: isAttester,
      eip712DomainMatches: onchainDomain === oracleDomainSeparator(config.chainId, deployment.eventOracle),
      relayerHasGas: balance > 0n,
    };
    return { ok: Object.values(checks).every(Boolean), ...base, checks, relayerBalanceEth: formatEther(balance) };
  } catch (err) {
    return { ok: false, ...base, error: `chain unreachable: ${describeError(err)}` };
  }
}

const app = createApp({
  corsOrigins: config.corsOrigins,
  bus,
  pipeline,
  resolver,
  webhookSecret: config.webhookSecret,
  demoSecret: config.demoSecret,
  defaultProjectId: BigInt(getSeed(config.chainId)?.libraryA ?? 1),
  health,
});

process.on("unhandledRejection", (err) => console.error("[adapter] unhandled rejection:", describeError(err)));

serve({ fetch: app.fetch, port: config.port }, async (info) => {
  console.log(`[adapter] listening on http://localhost:${info.port}  chain=${config.chain} (${config.chainId})`);
  console.log(`[adapter] oracle=${deployment.eventOracle} attester=${signer.address} relayer=${relayer.address}`);
  console.log(
    `[adapter] webhook ${config.webhookSecret ? "enabled" : "DISABLED (set GITHUB_WEBHOOK_SECRET)"}, ` +
      `simulate ${config.demoSecret ? "enabled" : "DISABLED (set DEMO_SECRET)"}`,
  );
  const h = await health();
  if (h.ok) console.log("[adapter] self-check ok:", JSON.stringify(h.checks));
  else console.warn("[adapter] SELF-CHECK FAILED:", JSON.stringify(h.checks ?? h.error));
});
