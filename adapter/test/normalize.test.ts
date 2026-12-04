import { describe, expect, it } from "vitest";
import { EventType, Severity } from "@cascade/shared";
import { keccak256, toBytes } from "viem";
import {
  isAttestableRelease,
  isCriticalRelease,
  normalizeRepoUrl,
  releaseToAttestation,
  simulatedAttestation,
  type ReleasePayload,
} from "../src/normalize";
import { fixture } from "./helpers";

const withRelease = (patch: Partial<ReleasePayload["release"]>): ReleasePayload => {
  const p = fixture();
  Object.assign(p.release, { name: "", body: "", tag_name: "v1.0.0" }, patch);
  return p;
};

describe("normalizeRepoUrl", () => {
  it.each([
    ["https://github.com/Cascade-Demo/Library-A", "https://github.com/cascade-demo/library-a"],
    ["https://github.com/cascade-demo/library-a/", "https://github.com/cascade-demo/library-a"],
    ["https://github.com/cascade-demo/library-a.git", "https://github.com/cascade-demo/library-a"],
    ["http://www.github.com/cascade-demo/library-a", "https://github.com/cascade-demo/library-a"],
    ["  https://github.com/cascade-demo/library-a  ", "https://github.com/cascade-demo/library-a"],
  ])("%s → %s", (input, expected) => expect(normalizeRepoUrl(input)).toBe(expected));
});

describe("isCriticalRelease", () => {
  it("tag suffix -critical (any case)", () => {
    expect(isCriticalRelease(withRelease({ tag_name: "v2.0.0-critical" }))).toBe(true);
    expect(isCriticalRelease(withRelease({ tag_name: "v2.0.0-CRITICAL" }))).toBe(true);
  });
  it("[critical] marker in title or body", () => {
    expect(isCriticalRelease(withRelease({ name: "v2 [critical] fix" }))).toBe(true);
    expect(isCriticalRelease(withRelease({ body: "notes\n[Critical]" }))).toBe(true);
  });
  it("plain releases, 'critical' in prose and drafts are not critical", () => {
    expect(isCriticalRelease(withRelease({ tag_name: "v2.0.0" }))).toBe(false);
    expect(isCriticalRelease(withRelease({ tag_name: "v2.0.0-critical-fix" }))).toBe(false);
    expect(isCriticalRelease(withRelease({ body: "not a critical change" }))).toBe(false);
    expect(isCriticalRelease(withRelease({ tag_name: "v2.0.0-critical", draft: true }))).toBe(false);
  });
  it("isAttestableRelease requires event=release, action=published", () => {
    expect(isAttestableRelease("release", fixture())).toBe(true);
    expect(isAttestableRelease("release", { ...fixture(), action: "edited" })).toBe(false);
    expect(isAttestableRelease("push", fixture())).toBe(false);
    expect(isAttestableRelease("release", { action: "published" })).toBe(false);
  });
});

describe("releaseToAttestation", () => {
  it("maps the real payload shape", () => {
    const a = releaseToAttestation(fixture(), "d-123", 4n);
    expect(a).toEqual({
      projectId: 4n,
      eventType: EventType.CRITICAL_RELEASE,
      severity: Severity.CRITICAL,
      version: "v2.0.0-critical",
      evidenceURI: "https://github.com/cascade-demo/library-a/releases/tag/v2.0.0-critical",
      sourceId: keccak256(toBytes("d-123")),
      timestamp: BigInt(Date.parse("2026-12-04T11:00:00Z") / 1000), // release.published_at
    });
  });
  it("falls back to now when published_at is missing", () => {
    const p = fixture();
    p.release.published_at = null;
    const now = new Date("2030-01-01T00:00:00Z");
    expect(releaseToAttestation(p, "d", 1n, now).timestamp).toBe(BigInt(now.getTime() / 1000));
  });
});

describe("simulatedAttestation", () => {
  it("is honestly labelled and unique per nonce", () => {
    const a = simulatedAttestation({ projectId: 1n, nonce: "n1", version: "v9.0.0-critical" });
    const b = simulatedAttestation({ projectId: 1n, nonce: "n2", version: "v9.0.0-critical" });
    expect(a.evidenceURI).toBe("simulated://project/1/releases/v9.0.0-critical");
    expect(a.eventType).toBe(EventType.CRITICAL_RELEASE);
    expect(a.severity).toBe(Severity.CRITICAL);
    expect(a.sourceId).not.toBe(b.sourceId);
  });
});
