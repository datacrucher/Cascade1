/**
 * Bounty Estimator: an off-chain INR planning calculator for remediation bounties.
 *
 * Pure module: no React, wagmi, viem or token imports. It only advises the maintainer; it never sets,
 * converts or deposits the on-chain escrow (that is the builder's "Escrow amount", in the token).
 *
 *   Base cost        = hours × hourly rate
 *   Urgency premium  = base cost × urgency % / 100
 *   Unrounded bounty = base cost + urgency premium
 *   Suggested bounty = unrounded bounty rounded to the nearest ₹1,000 (halves round up)
 *
 * Arithmetic runs in integer paise (₹1 = 100 paise) so rounding is exact for every realistic input.
 */

export interface EstimatorInput {
  /** Estimated effort for the whole remediation scope, in hours (> 0). */
  hours: number;
  /** Blended hourly rate in rupees (> 0). */
  ratePerHour: number;
  /** Urgency premium in percent, 0..100 inclusive. */
  urgencyPct: number;
}

/** What estimateBounty accepts: numbers, or the raw strings typed into the form. */
export type EstimatorRawInput = { [K in keyof EstimatorInput]: number | string };

/** All values are in rupees. There is deliberately no token amount, decimals or exchange rate here. */
export interface BountyEstimate {
  baseCost: number;
  urgencyPremium: number;
  unrounded: number;
  suggested: number;
}

/** One message per invalid field; `total` covers results too large to compute exactly. */
export type EstimatorErrors = Partial<Record<keyof EstimatorInput | "total", string>>;

export type EstimateResult = { ok: true; value: BountyEstimate } | { ok: false; errors: EstimatorErrors };

export const ESTIMATOR_DEFAULTS: Readonly<EstimatorInput> = Object.freeze({ hours: 30, ratePerHour: 1500, urgencyPct: 10 });

export type SeverityPresetId = "low" | "medium" | "high" | "critical";

export interface SeverityPreset extends EstimatorInput {
  id: SeverityPresetId;
  label: string;
}

/**
 * Illustrative planning tiers, not market prices. Every tier uses the same rate and premium as the
 * defaults; only the hours differ, so a tier always agrees with the formula:
 * Low ₹5,000 · Medium ₹15,000 · High ₹30,000 · Critical ₹50,000 (suggested).
 * A tier is a planning label only: it never changes a commitment's on-chain minimum severity.
 */
export const SEVERITY_PRESETS: readonly SeverityPreset[] = Object.freeze([
  { id: "low", label: "Low", hours: 3, ratePerHour: 1500, urgencyPct: 10 },
  { id: "medium", label: "Medium", hours: 9, ratePerHour: 1500, urgencyPct: 10 },
  { id: "high", label: "High", hours: 18, ratePerHour: 1500, urgencyPct: 10 },
  { id: "critical", label: "Critical", hours: 30, ratePerHour: 1500, urgencyPct: 10 },
]);

export const DEFAULT_PRESET_ID: SeverityPresetId = "critical";

/** ₹1,000 in paise: the rounding step for the suggested bounty. */
const ROUNDING_STEP_PAISE = 100_000;

const NUMBER_RE = /^[-+]?(\d+\.?\d*|\.\d+)$/;

/** undefined = empty; NaN = not a number. Accepts "1,500" (grouping commas are ignored). */
function toNumber(v: number | string): number | undefined {
  if (typeof v === "number") return v;
  const t = v.replace(/,/g, "").trim();
  if (t === "") return undefined;
  return NUMBER_RE.test(t) ? Number(t) : NaN;
}

/** A finite number in range, or the message to show next to the input. */
function check(
  v: number | string,
  inRange: (n: number) => boolean,
  msg: { empty: string; nan: string; range: string },
): { n: number; error?: undefined } | { n?: undefined; error: string } {
  const n = toNumber(v);
  if (n === undefined) return { error: msg.empty };
  if (!Number.isFinite(n)) return { error: msg.nan };
  if (!inRange(n)) return { error: msg.range };
  return { n };
}

/** Validate the inputs and compute the estimate. Never throws. */
export function estimateBounty(input: EstimatorRawInput): EstimateResult {
  const hours = check(input.hours, (n) => n > 0, {
    empty: "Enter the estimated hours.",
    nan: "Hours must be a number.",
    range: "Hours must be more than 0.",
  });
  const rate = check(input.ratePerHour, (n) => n > 0, {
    empty: "Enter an hourly rate.",
    nan: "Hourly rate must be a number.",
    range: "Hourly rate must be more than ₹0.",
  });
  const pct = check(input.urgencyPct, (n) => n >= 0 && n <= 100, {
    empty: "Enter an urgency premium from 0 to 100.",
    nan: "Urgency premium must be a number.",
    range: "Urgency premium must be from 0 to 100%.",
  });

  if (hours.n === undefined || rate.n === undefined || pct.n === undefined) {
    const errors: EstimatorErrors = {};
    if (hours.error) errors.hours = hours.error;
    if (rate.error) errors.ratePerHour = rate.error;
    if (pct.error) errors.urgencyPct = pct.error;
    return { ok: false, errors };
  }

  const basePaise = Math.round(hours.n * rate.n * 100);
  const premiumPaise = Math.round((basePaise * pct.n) / 100);
  const unroundedPaise = basePaise + premiumPaise;
  // Half up to the nearest ₹1,000 (all values are non-negative here).
  const suggestedPaise = Math.floor((unroundedPaise + ROUNDING_STEP_PAISE / 2) / ROUNDING_STEP_PAISE) * ROUNDING_STEP_PAISE;

  if (!Number.isSafeInteger(suggestedPaise) || !Number.isSafeInteger(unroundedPaise)) {
    return { ok: false, errors: { total: "These inputs are too large to estimate exactly." } };
  }

  return {
    ok: true,
    value: {
      baseCost: basePaise / 100,
      urgencyPremium: premiumPaise / 100,
      unrounded: unroundedPaise / 100,
      suggested: suggestedPaise / 100,
    },
  };
}

const INR = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Indian grouping, whole rupees: 50000 → "₹50,000", 100000 → "₹1,00,000". */
export function formatInr(rupees: number): string {
  return INR.format(rupees);
}
