import { connectorsForWallets, type Wallet } from "@rainbow-me/rainbowkit";
import { injectedWallet, metaMaskWallet, rainbowWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, createConnector, http, mock } from "wagmi";
import type { Address } from "viem";
import { CHAIN, IS_ANVIL, RPC_URL, WALLETCONNECT_PROJECT_ID } from "./env";

/**
 * Anvil demo accounts (PUBLIC dev accounts, unlocked on the node). The connector forwards
 * eth_sendTransaction to Anvil, which signs it: real transactions through the real contracts,
 * no browser extension needed. Only offered when NEXT_PUBLIC_CHAIN=anvil.
 */
export const ANVIL_ACCOUNTS: { id: string; label: string; role: string; address: Address; color: string }[] = [
  { id: "b-maint", label: "B maintainer", role: "Project B maintainer", address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906", color: "#f59e0b" },
  { id: "contributor", label: "Contributor", role: "Contributor", address: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65", color: "#38bdf8" },
  { id: "c-maint", label: "C maintainer", role: "Project C maintainer", address: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc", color: "#a78bfa" },
  { id: "b-maint-2", label: "B maintainer 2", role: "Project B maintainer", address: "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955", color: "#fbbf24" },
  { id: "a-maint", label: "A maintainer", role: "Library A maintainer", address: "0x976EA74026E726554dB657fA54763abd0C3a0aa9", color: "#f87171" },
];

const icon = (letter: string, color: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="${color}"/><text x="32" y="43" font-size="30" font-family="Arial" font-weight="bold" text-anchor="middle" fill="#0b0f17">${letter}</text></svg>`,
  )}`;

function anvilWallet(a: (typeof ANVIL_ACCOUNTS)[number]): () => Wallet {
  return () => ({
    id: `anvil-${a.id}`,
    name: `${a.label} (Anvil)`,
    iconUrl: icon(a.label[0], a.color),
    iconBackground: a.color,
    createConnector: (walletDetails) =>
      createConnector((config) => {
        const id = `anvil-${a.id}`;
        const base = mock({ accounts: [a.address], features: { reconnect: true } })(config);
        // wagmi's mock connector keeps "connected" in memory only, so a page reload would drop the
        // wallet mid-demo. Persist it like the injected connector's shimDisconnect: after a reload,
        // reconnect only the demo account used last, unless the user explicitly disconnected it.
        const disconnectedKey = `${id}.disconnected`;
        return {
          ...base,
          ...walletDetails,
          id,
          name: `${a.label} (Anvil)`,
          async connect(params) {
            const result = await base.connect.call(this, params);
            await config.storage?.removeItem(disconnectedKey);
            return result;
          },
          async disconnect() {
            await base.disconnect.call(this);
            await config.storage?.setItem(disconnectedKey, true);
          },
          async isAuthorized() {
            if (await config.storage?.getItem(disconnectedKey)) return false;
            return (await config.storage?.getItem("recentConnectorId")) === id;
          },
        } as typeof base;
      }),
  });
}

const realWallets = WALLETCONNECT_PROJECT_ID
  ? [injectedWallet, metaMaskWallet, rainbowWallet, walletConnectWallet]
  : [injectedWallet]; // without a WalletConnect project id, only browser-extension wallets

const connectors = connectorsForWallets(
  [
    ...(IS_ANVIL ? [{ groupName: "Anvil demo accounts", wallets: ANVIL_ACCOUNTS.map(anvilWallet) }] : []),
    { groupName: "Browser wallets", wallets: realWallets },
  ],
  { appName: "Cascade", projectId: WALLETCONNECT_PROJECT_ID || "cascade-local-only" },
);

export const wagmiConfig = createConfig({
  chains: [CHAIN],
  connectors,
  transports: { [CHAIN.id]: http(RPC_URL, { batch: true }) },
  pollingInterval: IS_ANVIL ? 1_000 : 4_000,
  ssr: true,
});
