import { EventType, Severity, type EventAttestation } from "@cascade/shared";
import { keccak256, toBytes } from "viem";

/** The subset of a GitHub `release` webhook payload we rely on. */
export interface ReleasePayload {
  action: string;
  release: {
    html_url: string;
    tag_name: string;
    name: string | null;
    body: string | null;
    draft: boolean;
    prerelease: boolean;
    published_at: string | null;
  };
  repository: { html_url: string; full_name: string };
}

/**
 * Canonical form used to match a repo URL against ProjectRegistry entries:
 * lowercase, https, no "www.", no trailing slash or ".git".
 */
export function normalizeRepoUrl(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^http:\/\//, "https://")
    .replace("://www.", "://")
    .replace(/\.git$/, "")
    .replace(/\/+$/, "");
}

/**
 * A release is CRITICAL when its tag ends in "-critical" (e.g. v2.0.0-critical), or its title/body carries a
 * "[critical]" marker. GitHub releases have no labels, so the "[critical]" marker plays that role.
 */
export function isCriticalRelease(p: ReleasePayload): boolean {
  const r = p.release;
  if (r.draft) return false;
  if (/-critical$/i.test(r.tag_name.trim())) return true;
  const marker = /\[critical\]/i;
  return marker.test(r.name ?? "") || marker.test(r.body ?? "");
}

/** Should this webhook become an attestation (before the repo lookup)? */
export function isAttestableRelease(event: string | undefined, payload: unknown): payload is ReleasePayload {
  if (event !== "release") return false;
  const p = payload as Partial<ReleasePayload>;
  return p?.action === "published" && !!p.release && !!p.repository && isCriticalRelease(p as ReleasePayload);
}

/** sourceId = keccak256(GitHub delivery id): unique per delivery, rejected by the oracle if reused. */
export function sourceIdFor(deliveryId: string): `0x${string}` {
  return keccak256(toBytes(deliveryId));
}

function toUnixSeconds(iso: string | null, fallback: Date): bigint {
  const ms = iso ? Date.parse(iso) : NaN;
  return BigInt(Math.floor((Number.isFinite(ms) ? ms : fallback.getTime()) / 1000));
}

/** Normalise a critical GitHub release into an EventAttestation for `projectId`. */
export function releaseToAttestation(
  p: ReleasePayload,
  deliveryId: string,
  projectId: bigint,
  now: Date = new Date(),
): EventAttestation {
  return {
    projectId,
    eventType: EventType.CRITICAL_RELEASE,
    severity: Severity.CRITICAL,
    version: p.release.tag_name,
    evidenceURI: p.release.html_url,
    sourceId: sourceIdFor(deliveryId),
    timestamp: toUnixSeconds(p.release.published_at, now),
  };
}

/** The simulate-button attestation: same shape, honestly labelled `simulated://` in evidenceURI. */
export function simulatedAttestation(opts: {
  projectId: bigint;
  version?: string;
  severity?: number;
  nonce: string;
  now?: Date;
}): EventAttestation {
  const now = opts.now ?? new Date();
  const version = opts.version ?? `v${now.toISOString().slice(0, 10).replaceAll("-", ".")}-critical`;
  return {
    projectId: opts.projectId,
    eventType: EventType.CRITICAL_RELEASE,
    severity: opts.severity ?? Severity.CRITICAL,
    version,
    evidenceURI: `simulated://project/${opts.projectId}/releases/${encodeURIComponent(version)}`,
    sourceId: sourceIdFor(`simulate:${opts.nonce}`),
    timestamp: BigInt(Math.floor(now.getTime() / 1000)),
  };
}
