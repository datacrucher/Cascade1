import { EventType, Severity, TriggerKind } from "@cascade/shared";
import { formatUsdc } from "./format";
import type { RuleDraft } from "./format";

export interface CommitmentFormValues {
  ownerProject: number;
  triggerKind: number;
  upstreamProject: number;
  sourceCommitment: number;
  minSeverity: number;
  approvals: number;
  requiresClaim: boolean;
  actionType: number;
  amount: bigint;
}

/** Convert editable form values into the contract-independent rule preview shape. */
export function createCommitmentDraft(values: CommitmentFormValues): RuleDraft {
  const isUpstreamEvent = values.triggerKind === TriggerKind.UPSTREAM_EVENT;

  return {
    ownerProject: values.ownerProject,
    trigger: {
      kind: values.triggerKind,
      projectId: isUpstreamEvent ? values.upstreamProject : 0,
      eventType: isUpstreamEvent ? EventType.CRITICAL_RELEASE : EventType.NONE,
      sourceCommitmentId: isUpstreamEvent ? 0 : values.sourceCommitment,
    },
    condition: {
      minSeverity: isUpstreamEvent ? values.minSeverity : Severity.LOW,
      requiresClaim: values.requiresClaim,
      approvalsRequired: values.requiresClaim ? values.approvals : 0,
      deadline: 0,
    },
    action: { actionType: values.actionType },
    amount: values.amount,
  };
}

export interface CommitmentFormProblemInput {
  connected: boolean;
  hasMaintainedProjects: boolean;
  amount?: bigint;
  balance?: bigint;
  triggerKind: number;
  upstreamProject: number;
  sourceCommitment: number;
}

/** Return the first actionable validation message, or undefined when the form can proceed. */
export function getCommitmentFormProblem(input: CommitmentFormProblemInput): string | undefined {
  if (!input.connected) return "Connect a maintainer wallet to create a commitment.";
  if (!input.hasMaintainedProjects) return "This wallet doesn't maintain any registered project.";
  if (!input.amount || input.amount === 0n) return "Enter an escrow amount.";
  if (input.balance !== undefined && input.amount > input.balance) {
    return `Not enough USDC: this wallet holds ${formatUsdc(input.balance)}. Mint test USDC in Sandbox.`;
  }
  if (input.triggerKind === TriggerKind.UPSTREAM_EVENT && !input.upstreamProject) {
    return "Choose the upstream project.";
  }
  if (input.triggerKind === TriggerKind.COMMITMENT_EXECUTED && !input.sourceCommitment) {
    return "Choose the commitment to react to.";
  }
  return undefined;
}
