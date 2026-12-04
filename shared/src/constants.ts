// Mirrors contracts/src/CascadeTypes.sol. Order matters: values are the uint8 on-chain.

export const EventType = {
  NONE: 0,
  CRITICAL_RELEASE: 1,
  BREAKING_RELEASE: 2,
  MAINTAINER_INACTIVE: 3,
} as const;
export type EventType = (typeof EventType)[keyof typeof EventType];

export const Severity = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
  CRITICAL: 3,
} as const;
export type Severity = (typeof Severity)[keyof typeof Severity];

export const TriggerKind = {
  UPSTREAM_EVENT: 0,
  COMMITMENT_EXECUTED: 1,
} as const;
export type TriggerKind = (typeof TriggerKind)[keyof typeof TriggerKind];

export const ActionType = {
  RELEASE_BOUNTY: 0,
  MATCH_CLAIMANT: 1,
  PAUSE_STREAM: 2,
  RESUME_STREAM: 3,
  ARM_BOUNTY: 4,
} as const;
export type ActionType = (typeof ActionType)[keyof typeof ActionType];

export const State = {
  ACTIVE: 0,
  TRIGGERED: 1,
  CLAIMED: 2,
  EXECUTED: 3,
  EXPIRED: 4,
  REFUNDED: 5,
} as const;
export type State = (typeof State)[keyof typeof State];

export const ClaimStatus = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
} as const;
export type ClaimStatus = (typeof ClaimStatus)[keyof typeof ClaimStatus];

export const MAX_DEPTH = 3;
export const MAX_SUBSCRIBERS = 10;
export const USDC_DECIMALS = 6;

/** Reverse lookup: numeric enum value → name (for UI labels / logs). */
export function enumName<T extends Record<string, number>>(e: T, value: number): keyof T | undefined {
  return (Object.keys(e) as (keyof T)[]).find((k) => e[k] === value);
}
