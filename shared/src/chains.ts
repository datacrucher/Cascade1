import { foundry, sepolia } from "viem/chains";
import type { Chain } from "viem";

/** The two supported networks. `anvil` is local Foundry (31337), `sepolia` is Ethereum Sepolia (11155111). */
export const CASCADE_CHAINS = {
  anvil: foundry,
  sepolia,
} as const satisfies Record<string, Chain>;

export function explorerTxUrl(chainId: number, hash: string): string | undefined {
  return chainId === sepolia.id ? `https://sepolia.etherscan.io/tx/${hash}` : undefined;
}

export function explorerAddressUrl(chainId: number, address: string): string | undefined {
  return chainId === sepolia.id ? `https://sepolia.etherscan.io/address/${address}` : undefined;
}
