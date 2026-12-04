import { CASCADE_CHAINS } from "@cascade/shared";
import { createPublicClient, createWalletClient, http, type PublicClient, type WalletClient, type Transport, type Chain, type Account } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Config } from "./config";

export interface Clients {
  publicClient: PublicClient<Transport, Chain>;
  walletClient: WalletClient<Transport, Chain, Account>;
}

/** viem clients. The wallet client holds ONLY the relayer key (pays gas, has no authority). */
export function createClients(config: Config): Clients {
  const chain = CASCADE_CHAINS[config.chain];
  const transport = http(config.rpcUrl, { retryCount: 3, timeout: 20_000 });
  const pollingInterval = config.chain === "anvil" ? 250 : 2_000;
  return {
    publicClient: createPublicClient({ chain, transport, pollingInterval }),
    walletClient: createWalletClient({
      account: privateKeyToAccount(config.relayerKey),
      chain,
      transport,
      pollingInterval,
    }),
  };
}
