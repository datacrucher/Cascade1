import type { Deployment } from "@cascade/shared";
import { generatePrivateKey } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const fakeDeployment = (chainId: number): Deployment => ({
  chainId,
  deployBlock: 1,
  deployer: "0x0000000000000000000000000000000000000001",
  attester: "0x0000000000000000000000000000000000000002",
  mockUSDC: "0x0000000000000000000000000000000000000003",
  projectRegistry: "0x0000000000000000000000000000000000000004",
  eventOracle: "0x0000000000000000000000000000000000000005",
  commitmentEngine: "0x0000000000000000000000000000000000000006",
});

const ANVIL_KEY_1 = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const ANVIL_KEY_2 = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";

function sepoliaEnv(over: Record<string, string | undefined> = {}) {
  return {
    CHAIN: "sepolia",
    SEPOLIA_RPC_URL: "https://sepolia.example/rpc",
    ATTESTER_PRIVATE_KEY: generatePrivateKey(),
    RELAYER_PRIVATE_KEY: generatePrivateKey(),
    GITHUB_WEBHOOK_SECRET: "a-long-webhook-secret-123",
    DEMO_SECRET: "a-long-demo-secret-4567",
    ...over,
  };
}

const load = (env: Record<string, string | undefined>) => loadConfig(env, fakeDeployment);

describe("loadConfig", () => {
  it("anvil: works with an empty env (public dev keys, default demo secret, webhook off)", () => {
    const c = load({});
    expect(c.chain).toBe("anvil");
    expect(c.chainId).toBe(31337);
    expect(c.attesterKey).toBe(ANVIL_KEY_1);
    expect(c.relayerKey).toBe(ANVIL_KEY_2);
    expect(c.demoSecret).toBe("anvil-demo");
    expect(c.webhookSecret).toBeUndefined();
  });

  it("sepolia: accepts a complete config", () => {
    const c = load(sepoliaEnv());
    expect(c.chainId).toBe(11155111);
    expect(c.demoSecret).toBe("a-long-demo-secret-4567");
    expect(c.deployment.chainId).toBe(11155111);
  });

  it("sepolia: refuses Anvil's public dev keys for attester and relayer", () => {
    expect(() => load(sepoliaEnv({ ATTESTER_PRIVATE_KEY: ANVIL_KEY_1 }))).toThrow(/ATTESTER_PRIVATE_KEY.*PUBLIC dev keys/);
    expect(() => load(sepoliaEnv({ RELAYER_PRIVATE_KEY: ANVIL_KEY_2 }))).toThrow(/RELAYER_PRIVATE_KEY.*PUBLIC dev keys/);
  });

  it("sepolia: requires keys and a real RPC URL", () => {
    expect(() => load(sepoliaEnv({ ATTESTER_PRIVATE_KEY: undefined }))).toThrow(/ATTESTER_PRIVATE_KEY is required/);
    expect(() => load(sepoliaEnv({ SEPOLIA_RPC_URL: "<your-alchemy-key>" }))).toThrow(/SEPOLIA_RPC_URL/);
    expect(() => load(sepoliaEnv({ SEPOLIA_RPC_URL: "https://eth-sepolia.g.alchemy.com/v2/<your-alchemy-key>" }))).toThrow(
      /SEPOLIA_RPC_URL/,
    );
  });

  it("refuses the same key for attester and relayer", () => {
    const k = generatePrivateKey();
    expect(() => load(sepoliaEnv({ ATTESTER_PRIVATE_KEY: k, RELAYER_PRIVATE_KEY: k }))).toThrow(/must be different/);
  });

  it("sepolia: .env.example placeholders count as unset (simulate + webhook stay disabled)", () => {
    const c = load(sepoliaEnv({ DEMO_SECRET: "<random-long-string>", GITHUB_WEBHOOK_SECRET: "<random-long-string>" }));
    expect(c.demoSecret).toBeUndefined();
    expect(c.webhookSecret).toBeUndefined();
  });

  it("sepolia: refuses short secrets on a public adapter", () => {
    expect(() => load(sepoliaEnv({ DEMO_SECRET: "short" }))).toThrow(/DEMO_SECRET must be at least 16/);
    expect(() => load(sepoliaEnv({ GITHUB_WEBHOOK_SECRET: "short" }))).toThrow(/GITHUB_WEBHOOK_SECRET must be at least 16/);
  });
});
