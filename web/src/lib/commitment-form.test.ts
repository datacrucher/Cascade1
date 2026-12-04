import { ActionType, EventType, Severity, TriggerKind } from "@cascade/shared";
import { describe, expect, it } from "vitest";
import { createCommitmentDraft, getCommitmentFormProblem } from "./commitment-form";

describe("createCommitmentDraft", () => {
  it("creates an upstream release claim with the selected approvals and severity", () => {
    expect(createCommitmentDraft({
      ownerProject: 3,
      triggerKind: TriggerKind.UPSTREAM_EVENT,
      upstreamProject: 8,
      sourceCommitment: 12,
      minSeverity: Severity.HIGH,
      approvals: 2,
      requiresClaim: true,
      actionType: ActionType.RELEASE_BOUNTY,
      amount: 500_000000n,
    })).toEqual({
      ownerProject: 3,
      trigger: { kind: TriggerKind.UPSTREAM_EVENT, projectId: 8, eventType: EventType.CRITICAL_RELEASE, sourceCommitmentId: 0 },
      condition: { minSeverity: Severity.HIGH, requiresClaim: true, approvalsRequired: 2, deadline: 0 },
      action: { actionType: ActionType.RELEASE_BOUNTY },
      amount: 500_000000n,
    });
  });

  it("clears upstream-only fields for commitment-executed matching", () => {
    const draft = createCommitmentDraft({
      ownerProject: 3,
      triggerKind: TriggerKind.COMMITMENT_EXECUTED,
      upstreamProject: 8,
      sourceCommitment: 12,
      minSeverity: Severity.CRITICAL,
      approvals: 2,
      requiresClaim: false,
      actionType: ActionType.MATCH_CLAIMANT,
      amount: 100_000000n,
    });
    expect(draft.trigger).toEqual({ kind: TriggerKind.COMMITMENT_EXECUTED, projectId: 0, eventType: EventType.NONE, sourceCommitmentId: 12 });
    expect(draft.condition).toEqual({ minSeverity: Severity.LOW, requiresClaim: false, approvalsRequired: 0, deadline: 0 });
  });
});

describe("getCommitmentFormProblem", () => {
  const valid = {
    connected: true,
    hasMaintainedProjects: true,
    amount: 100_000000n,
    balance: 200_000000n,
    triggerKind: TriggerKind.UPSTREAM_EVENT,
    upstreamProject: 8,
    sourceCommitment: 0,
  };

  it("allows a valid upstream commitment", () => {
    expect(getCommitmentFormProblem(valid)).toBeUndefined();
  });

  it("reports missing wallet, maintained project, and amount", () => {
    expect(getCommitmentFormProblem({ ...valid, connected: false })).toMatch(/Connect a maintainer wallet/);
    expect(getCommitmentFormProblem({ ...valid, hasMaintainedProjects: false })).toMatch(/doesn't maintain/);
    expect(getCommitmentFormProblem({ ...valid, amount: undefined })).toMatch(/escrow amount/);
  });

  it("rejects an amount above the available balance", () => {
    expect(getCommitmentFormProblem({ ...valid, amount: 300_000000n })).toMatch(/Not enough USDC/);
  });

  it("validates the selected trigger target", () => {
    expect(getCommitmentFormProblem({ ...valid, upstreamProject: 0 })).toMatch(/upstream project/);
    expect(getCommitmentFormProblem({ ...valid, triggerKind: TriggerKind.COMMITMENT_EXECUTED, sourceCommitment: 0 })).toMatch(/commitment to react to/);
  });
});
