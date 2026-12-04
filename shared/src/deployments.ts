import type { Address } from "viem";
import { rawDeployments, rawSeeds } from "../addresses";

/** Written by contracts/script/Deploy.s.sol to shared/addresses/<chainId>.json */
export interface Deployment {
  chainId: number;
  deployBlock: number;
  deployer: Address;
  attester: Address;
  mockUSDC: Address;
  projectRegistry: Address;
  eventOracle: Address;
  commitmentEngine: Address;
}

/** Written by contracts/script/Seed.s.sol to shared/addresses/<chainId>.seed.json */
export interface SeedInfo {
  libraryA: number;
  projectB: number;
  projectC: number;
  b1: number;
  c1: number;
  b1Created: boolean;
}

export const CHAIN_IDS = { anvil: 31337, sepolia: 11155111 } as const;
export type ChainName = keyof typeof CHAIN_IDS;

export function hasDeployment(chainId: number): boolean {
  return rawDeployments[chainId] !== undefined;
}

/** Contract addresses for `chainId`; throws with a helpful message if it was never deployed. */
export function getDeployment(chainId: number): Deployment {
  const d = rawDeployments[chainId];
  if (!d) {
    throw new Error(
      `No Cascade deployment for chainId ${chainId}. Run \`pnpm deploy:local\` (anvil) or \`pnpm deploy:sepolia\`.`,
    );
  }
  return d as Deployment;
}

/** Demo seed ids for `chainId`, if Seed.s.sol has been run there. */
export function getSeed(chainId: number): SeedInfo | undefined {
  return rawSeeds[chainId] as SeedInfo | undefined;
}
