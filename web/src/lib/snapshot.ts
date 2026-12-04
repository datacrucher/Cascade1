import { commitmentEngineAbi, projectRegistryAbi, State, type Deployment } from "@cascade/shared";
import type { Address, Hex, PublicClient } from "viem";

export interface Project {
  id: number;
  name: string;
  repoUrl: string;
  maintainers: Address[];
  threshold: number;
  /** Upstream project ids this project depends on. */
  dependencies: number[];
}

export interface Claim {
  idx: number;
  claimant: Address;
  status: number;
  approvals: number;
  submittedAt: number;
  prUrl: string;
}

export interface Commitment {
  id: number;
  ownerProject: number;
  funder: Address;
  trigger: { kind: number; projectId: number; eventType: number; sourceCommitmentId: number };
  condition: { minSeverity: number; requiresClaim: boolean; approvalsRequired: number; deadline: number };
  action: { actionType: number; streamId: bigint };
  amount: bigint;
  /** currentState(): includes the time-derived EXPIRED. */
  state: number;
  depth: number;
  pendingClaims: number;
  triggerKey: Hex;
  cause: Hex;
  createdAt: number;
  triggeredAt: number;
  executedAt: number;
  executedRecipient?: Address;
  claims: Claim[];
}

export interface Snapshot {
  blockNumber: bigint;
  projects: Project[];
  commitments: Commitment[];
}

const ZERO = "0x0000000000000000000000000000000000000000";
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/**
 * Reads the whole (demo-scale) ecosystem. Individual eth_calls, batched by the http transport:
 * plain Anvil has no Multicall3.
 */
export async function loadSnapshot(client: PublicClient, d: Deployment): Promise<Snapshot> {
  const reg = { address: d.projectRegistry, abi: projectRegistryAbi } as const;
  const eng = { address: d.commitmentEngine, abi: commitmentEngineAbi } as const;

  const [blockNumber, projectCount, commitmentCount] = await Promise.all([
    client.getBlockNumber(),
    client.readContract({ ...reg, functionName: "projectCount" }),
    client.readContract({ ...eng, functionName: "commitmentCount" }),
  ]);

  const projects = await Promise.all(
    range(Number(projectCount)).map(async (id): Promise<Project> => {
      const [[name, repoUrl, maintainers, threshold], deps] = await Promise.all([
        client.readContract({ ...reg, functionName: "getProject", args: [BigInt(id)] }),
        client.readContract({ ...reg, functionName: "getDependencies", args: [BigInt(id)] }),
      ]);
      return { id, name, repoUrl, maintainers: [...maintainers], threshold, dependencies: deps.map(Number) };
    }),
  );

  const commitments = await Promise.all(
    range(Number(commitmentCount)).map(async (id): Promise<Commitment> => {
      const big = BigInt(id);
      const [c, claims, current, recipient] = await Promise.all([
        client.readContract({ ...eng, functionName: "getCommitment", args: [big] }),
        client.readContract({ ...eng, functionName: "getClaims", args: [big] }),
        client.readContract({ ...eng, functionName: "currentState", args: [big] }),
        client.readContract({ ...eng, functionName: "executedRecipient", args: [big] }),
      ]);
      return {
        id,
        ownerProject: Number(c.ownerProject),
        funder: c.funder,
        trigger: {
          kind: c.trigger.kind,
          projectId: Number(c.trigger.projectId),
          eventType: c.trigger.eventType,
          sourceCommitmentId: Number(c.trigger.sourceCommitmentId),
        },
        condition: {
          minSeverity: c.condition.minSeverity,
          requiresClaim: c.condition.requiresClaim,
          approvalsRequired: c.condition.approvalsRequired,
          deadline: Number(c.condition.deadline),
        },
        action: { actionType: c.action.actionType, streamId: c.action.streamId },
        amount: c.amount,
        state: current,
        depth: c.depth,
        pendingClaims: c.pendingClaims,
        triggerKey: c.triggerKey,
        cause: c.cause,
        createdAt: Number(c.createdAt),
        triggeredAt: Number(c.triggeredAt),
        executedAt: Number(c.executedAt),
        executedRecipient: recipient === ZERO ? undefined : recipient,
        claims: claims.map((cl, idx) => ({
          idx,
          claimant: cl.claimant,
          status: cl.status,
          approvals: cl.approvals,
          submittedAt: Number(cl.submittedAt),
          prUrl: cl.prUrl,
        })),
      };
    }),
  );

  return { blockNumber, projects, commitments };
}

export const isLive = (state: number) => state === State.ACTIVE || state === State.TRIGGERED || state === State.CLAIMED;

export function isMaintainerOf(p: Project | undefined, who?: Address): boolean {
  return !!p && !!who && p.maintainers.some((m) => m.toLowerCase() === who.toLowerCase());
}
