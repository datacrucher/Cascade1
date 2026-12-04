import { projectRegistryAbi } from "@cascade/shared";
import type { Address } from "viem";
import type { Clients } from "./chain";
import { normalizeRepoUrl } from "./normalize";

export interface RepoResolver {
  /** projectId registered for this repo URL (case/format-insensitive), or undefined. */
  resolve(repoUrl: string): Promise<bigint | undefined>;
  projectCount(): Promise<bigint>;
}

/**
 * Reads ProjectRegistry and caches repoUrl → projectId. On a miss it re-reads only the projects
 * registered since the last refresh, so newly registered repos are picked up without a restart.
 * (Sequential reads, no multicall: plain Anvil has no Multicall3.)
 */
export function createRepoResolver({ publicClient }: Pick<Clients, "publicClient">, registry: Address): RepoResolver {
  const cache = new Map<string, bigint>();
  let loaded = 0n;

  const projectCount = () =>
    publicClient.readContract({ address: registry, abi: projectRegistryAbi, functionName: "projectCount" });

  async function refresh(): Promise<void> {
    const count = await projectCount();
    for (let id = loaded + 1n; id <= count; id++) {
      const [, repoUrl] = await publicClient.readContract({
        address: registry,
        abi: projectRegistryAbi,
        functionName: "getProject",
        args: [id],
      });
      cache.set(normalizeRepoUrl(repoUrl), id);
    }
    loaded = count;
  }

  return {
    async resolve(repoUrl) {
      const key = normalizeRepoUrl(repoUrl);
      if (!cache.has(key)) await refresh();
      return cache.get(key);
    },
    projectCount,
  };
}
