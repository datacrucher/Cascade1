import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESET_ID,
  ESTIMATOR_DEFAULTS,
  SEVERITY_PRESETS,
  estimateBounty,
  formatInr,
  type EstimateResult,
  type EstimatorRawInput,
} from "./bounty";

const D = ESTIMATOR_DEFAULTS;

function value(r: EstimateResult) {
  if (!r.ok) throw new Error(`expected a valid estimate, got ${JSON.stringify(r.errors)}`);
  return r.value;
}

function errors(r: EstimateResult) {
  if (r.ok) throw new Error(`expected errors, got ${JSON.stringify(r.value)}`);
  return r.errors;
}

describe("estimateBounty: defaults", () => {
  it("are 30 h × ₹1,500 at 10%", () => {
    expect(ESTIMATOR_DEFAULTS).toEqual({ hours: 30, ratePerHour: 1500, urgencyPct: 10 });
  });

  it("gives ₹45,000 base, ₹4,500 premium, ₹49,500 unrounded, ₹50,000 suggested", () => {
    expect(value(estimateBounty(D))).toEqual({ baseCost: 45_000, urgencyPremium: 4_500, unrounded: 49_500, suggested: 50_000 });
  });

  it("accepts the raw strings typed into the form", () => {
    expect(value(estimateBounty({ hours: "30", ratePerHour: "1,500", urgencyPct: " 10 " })).suggested).toBe(50_000);
  });
});

describe("estimateBounty: severity presets", () => {
  const expected = {
    low: { hours: 3, unrounded: 4_950, suggested: 5_000 },
    medium: { hours: 9, unrounded: 14_850, suggested: 15_000 },
    high: { hours: 18, unrounded: 29_700, suggested: 30_000 },
    critical: { hours: 30, unrounded: 49_500, suggested: 50_000 },
  } as const;

  it("lists Low, Medium, High, Critical in order", () => {
    expect(SEVERITY_PRESETS.map((p) => p.label)).toEqual(["Low", "Medium", "High", "Critical"]);
  });

  it.each(SEVERITY_PRESETS.map((p) => [p.label, p] as const))("%s matches the planning table", (_label, preset) => {
    const want = expected[preset.id];
    expect(preset.hours).toBe(want.hours);
    expect(preset.ratePerHour).toBe(1500);
    expect(preset.urgencyPct).toBe(10);
    const v = value(estimateBounty(preset));
    expect(v.unrounded).toBe(want.unrounded);
    expect(v.suggested).toBe(want.suggested);
  });

  it("Critical is the default and equals the defaults", () => {
    expect(DEFAULT_PRESET_ID).toBe("critical");
    const critical = SEVERITY_PRESETS.find((p) => p.id === "critical")!;
    expect({ hours: critical.hours, ratePerHour: critical.ratePerHour, urgencyPct: critical.urgencyPct }).toEqual(ESTIMATOR_DEFAULTS);
  });
});

describe("estimateBounty: changing an input", () => {
  it("40 h gives ₹66,000 unrounded and suggested", () => {
    const v = value(estimateBounty({ ...D, hours: 40 }));
    expect(v.baseCost).toBe(60_000);
    expect(v.urgencyPremium).toBe(6_000);
    expect(v.unrounded).toBe(66_000);
    expect(v.suggested).toBe(66_000);
  });
});

describe("estimateBounty: rounding to the nearest ₹1,000", () => {
  it("rounds a half up: 1 h × ₹1,500 at 0% = ₹1,500 → ₹2,000", () => {
    const v = value(estimateBounty({ hours: 1, ratePerHour: 1500, urgencyPct: 0 }));
    expect(v.unrounded).toBe(1_500);
    expect(v.suggested).toBe(2_000);
  });

  it("rounds below a half down: 1 h × ₹1,499 at 0% → ₹1,000", () => {
    const v = value(estimateBounty({ hours: 1, ratePerHour: 1499, urgencyPct: 0 }));
    expect(v.unrounded).toBe(1_499);
    expect(v.suggested).toBe(1_000);
  });

  it("computes in paise, so float artefacts don't leak: 0.1 h × ₹3 at 0% = ₹0.30", () => {
    expect(value(estimateBounty({ hours: 0.1, ratePerHour: 3, urgencyPct: 0 })).baseCost).toBe(0.3);
  });
});

describe("estimateBounty: urgency bounds", () => {
  it.each([0, 100])("%s%% is valid", (urgencyPct) => {
    expect(estimateBounty({ ...D, urgencyPct }).ok).toBe(true);
  });

  it("100% doubles the base", () => {
    expect(value(estimateBounty({ ...D, urgencyPct: 100 })).unrounded).toBe(90_000);
  });

  it.each([-1, 100.01])("%s%% is invalid", (urgencyPct) => {
    expect(errors(estimateBounty({ ...D, urgencyPct })).urgencyPct).toMatch(/0 to 100/);
  });
});

describe("estimateBounty: invalid inputs", () => {
  it.each<[string, number | string]>([
    ["0", 0],
    ["-1", -1],
    ["NaN", NaN],
    ["Infinity", Infinity],
    ["empty", ""],
    ["blank", "   "],
    ["text", "abc"],
  ])("hours = %s is invalid", (_name, hours) => {
    const e = errors(estimateBounty({ ...D, hours }));
    expect(e.hours).toBeTruthy();
    expect(e.ratePerHour).toBeUndefined();
    expect(e.urgencyPct).toBeUndefined();
  });

  it.each([0, -5])("rate = %s is invalid", (ratePerHour) => {
    expect(errors(estimateBounty({ ...D, ratePerHour })).ratePerHour).toBeTruthy();
  });

  it.each([NaN, Infinity, -Infinity, ""])("urgency = %s is invalid", (urgencyPct) => {
    expect(errors(estimateBounty({ ...D, urgencyPct })).urgencyPct).toBeTruthy();
  });

  it("reports every invalid field at once and returns no result", () => {
    const r = estimateBounty({ hours: "", ratePerHour: 0, urgencyPct: 101 });
    expect(r.ok).toBe(false);
    expect(r).not.toHaveProperty("value");
    expect(Object.keys(errors(r)).sort()).toEqual(["hours", "ratePerHour", "urgencyPct"]);
  });

  it("refuses results too large to compute exactly", () => {
    const e = errors(estimateBounty({ hours: 1e12, ratePerHour: 1e12, urgencyPct: 0 }));
    expect(e.total).toBeTruthy();
  });
});

describe("formatInr", () => {
  it("uses Indian digit grouping and whole rupees", () => {
    expect(formatInr(100000)).toBe("₹1,00,000");
    expect(formatInr(50000)).toBe("₹50,000");
    expect(formatInr(4950)).toBe("₹4,950");
    expect(formatInr(22_00_00_000)).toBe("₹22,00,00,000");
  });
});

describe("independence from the on-chain escrow", () => {
  it("returns only INR fields: no token amount, decimals or exchange rate", () => {
    const v = value(estimateBounty(D));
    expect(Object.keys(v).sort()).toEqual(["baseCost", "suggested", "unrounded", "urgencyPremium"]);
    for (const x of Object.values(v)) expect(typeof x).toBe("number");
  });

  it("does not mutate its input", () => {
    const input: EstimatorRawInput = { hours: "30", ratePerHour: 1500, urgencyPct: 10 };
    estimateBounty(input);
    expect(input).toEqual({ hours: "30", ratePerHour: 1500, urgencyPct: 10 });
  });

  it("imports nothing (no wagmi, viem, @cascade/shared or React)", () => {
    const src = readFileSync(fileURLToPath(new URL("./bounty.ts", import.meta.url)), "utf8");
    expect(src).not.toMatch(/\bimport\b[^;]*\bfrom\b/);
    expect(src).not.toMatch(/\brequire\(/);
    for (const banned of ["wagmi", "viem", "@cascade/shared", "react"]) expect(src).not.toMatch(new RegExp(`["']${banned}`));
  });
});
