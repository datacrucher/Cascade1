"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { Button, Card, Hint, Label, Notice, inputCls } from "@/components/ui";
import {
  DEFAULT_PRESET_ID,
  ESTIMATOR_DEFAULTS,
  SEVERITY_PRESETS,
  estimateBounty,
  formatInr,
  type EstimatorInput,
  type SeverityPreset,
  type SeverityPresetId,
} from "@/lib/bounty";
import { formatUsdc } from "@/lib/format";

type Field = keyof EstimatorInput;
type Values = Record<Field, string>;

const toValues = (v: EstimatorInput): Values => ({
  hours: String(v.hours),
  ratePerHour: String(v.ratePerHour),
  urgencyPct: String(v.urgencyPct),
});

const FIELDS: { field: Field; label: string; unit: string; prefix?: boolean }[] = [
  { field: "hours", label: "Estimated hours", unit: "h" },
  { field: "ratePerHour", label: "Hourly rate", unit: "₹", prefix: true },
  { field: "urgencyPct", label: "Urgency premium", unit: "%" },
];

/**
 * Off-chain INR planning calculator shown under the builder's escrow amount.
 * It only advises: it never writes the escrow field, converts INR to tokens, or saves anything.
 * `escrowAmount` is echoed read-only so the two numbers are visibly separate.
 */
export function BountyEstimator({ escrowAmount }: { escrowAmount?: bigint }) {
  const uid = useId();
  const panelId = `${uid}-panel`;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Values>(() => toValues(ESTIMATOR_DEFAULTS));
  const [presetId, setPresetId] = useState<SeverityPresetId | undefined>(DEFAULT_PRESET_ID);

  const result = useMemo(() => estimateBounty(values), [values]);
  const preset = SEVERITY_PRESETS.find((p) => p.id === presetId);
  const tierLabel = preset?.label ?? "Custom";

  function choosePreset(p: SeverityPreset) {
    setValues(toValues(p));
    setPresetId(p.id);
  }

  function edit(field: Field, v: string) {
    setValues((prev) => ({ ...prev, [field]: v }));
    setPresetId(undefined);
  }

  return (
    <Card className="mt-5 overflow-hidden">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-zinc-900"
        >
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-zinc-900">Bounty Estimator — Calculate your remediation budget</span>
            <span className="mt-0.5 block text-[13px] text-zinc-500">
              Planning estimate:{" "}
              <span className="font-medium tabular-nums text-zinc-800">{result.ok ? formatInr(result.value.suggested) : "check the inputs"}</span>
              {" · "}
              {tierLabel}
            </span>
          </span>
          <Chevron open={open} />
        </button>
      </h3>

      {open && (
        <div id={panelId} className="@container space-y-5 border-t border-zinc-200 px-4 py-4">
          <p className="text-[13px] leading-5 text-zinc-600">
            Turn the estimated remediation effort into a defensible INR budget before you lock funds. It never changes the escrow amount.
          </p>

          <div>
            <div className="mb-1.5 text-[13px] font-medium text-zinc-700" id={`${uid}-tiers`}>
              Severity tier
            </div>
            <div role="group" aria-labelledby={`${uid}-tiers`} className="flex flex-wrap gap-2">
              {SEVERITY_PRESETS.map((p) => {
                const on = p.id === presetId;
                return (
                  <Button
                    key={p.id}
                    type="button"
                    variant={on ? "primary" : "secondary"}
                    size="sm"
                    aria-pressed={on}
                    onClick={() => choosePreset(p)}
                    className="tabular-nums"
                  >
                    {p.label} · {formatInr(estimateSuggested(p))}
                  </Button>
                );
              })}
              {!preset && (
                <span className="inline-flex h-8 items-center rounded-md border border-dashed border-zinc-300 px-3 text-[13px] font-medium text-zinc-600">
                  Custom
                </span>
              )}
            </div>
            <Hint>
              Illustrative planning tiers, not market prices. Each tier is {SEVERITY_PRESETS.map((p) => p.hours).join(" / ")} hours at ₹1,500/h with a 10% premium. A
              tier only fills the inputs below: it does not change the Minimum severity condition above.
            </Hint>
          </div>

          <div className="grid grid-cols-1 gap-4 @md:grid-cols-3">
            {FIELDS.map(({ field, label, unit, prefix }) => {
              const id = `${uid}-${field}`;
              const error = result.ok ? undefined : result.errors[field];
              return (
                <div key={field}>
                  <Label htmlFor={id}>{label}</Label>
                  <div className="relative">
                    {prefix && <Affix side="left">{unit}</Affix>}
                    <input
                      id={id}
                      inputMode="decimal"
                      autoComplete="off"
                      value={values[field]}
                      onChange={(e) => edit(field, e.target.value)}
                      aria-invalid={!!error}
                      aria-describedby={error ? `${id}-error` : undefined}
                      className={`${inputCls} tabular-nums ${prefix ? "pl-7" : "pr-8"} ${
                        error ? "border-red-400 focus:border-red-500 focus:ring-red-500" : ""
                      }`}
                    />
                    {!prefix && <Affix side="right">{unit}</Affix>}
                  </div>
                  {error && (
                    <p id={`${id}-error`} className="mt-1.5 text-xs text-red-700">
                      {error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {result.ok ? (
            <dl className="divide-y divide-zinc-100 rounded-md border border-zinc-200 text-[13px]">
              <Row term="Base cost" detail="hours × hourly rate">
                {formatInr(result.value.baseCost)}
              </Row>
              <Row term="Urgency premium" detail="base cost × urgency %">
                {formatInr(result.value.urgencyPremium)}
              </Row>
              <Row term="Unrounded bounty" detail="base cost + premium">
                {formatInr(result.value.unrounded)}
              </Row>
              <Row term="Suggested bounty" detail="nearest ₹1,000, halves up" strong>
                {formatInr(result.value.suggested)}
              </Row>
            </dl>
          ) : (
            <Notice tone="amber">{result.errors.total ?? "Fix the highlighted inputs to see an estimate."}</Notice>
          )}

          <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2">
            <div className="rounded-md border border-zinc-300 bg-white px-3.5 py-3">
              <div className="text-xs font-medium text-zinc-500">Real-world budget estimate (INR, off-chain)</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">{result.ok ? formatInr(result.value.suggested) : "–"}</div>
              <div className="mt-0.5 text-xs text-zinc-500">Planning only; not saved with the commitment</div>
            </div>
            <div className="rounded-md border border-dashed border-zinc-300 bg-zinc-50 px-3.5 py-3">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-500">
                On-chain escrow deposit
                <span className="rounded bg-zinc-200/70 px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-zinc-600">Read-only</span>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">{escrowAmount ? formatUsdc(escrowAmount) : "Not set"}</div>
              <div className="mt-0.5 text-xs text-zinc-500">MockUSDC test token · set in Escrow amount above</div>
            </div>
          </div>

          <Notice>
            The INR value is an illustrative budget estimate. Actual escrow is denominated in the configured blockchain token. No automatic INR conversion is
            performed.
          </Notice>
        </div>
      )}
    </Card>
  );
}

function estimateSuggested(p: SeverityPreset): number {
  const r = estimateBounty(p);
  return r.ok ? r.value.suggested : 0;
}

function Row({ term, detail, strong, children }: { term: string; detail: string; strong?: boolean; children: ReactNode }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 px-3.5 py-2 ${strong ? "bg-zinc-50" : ""}`}>
      <dt className="min-w-0">
        <span className={strong ? "font-semibold text-zinc-900" : "text-zinc-700"}>{term}</span>
        <span className="ml-1.5 text-xs text-zinc-400">{detail}</span>
      </dt>
      <dd className={`shrink-0 tabular-nums ${strong ? "text-sm font-semibold text-zinc-900" : "text-zinc-800"}`}>{children}</dd>
    </div>
  );
}

function Affix({ side, children }: { side: "left" | "right"; children: ReactNode }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-y-0 flex items-center text-[13px] text-zinc-500 ${side === "left" ? "left-3" : "right-3"}`}
    >
      {children}
    </span>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${open ? "rotate-180" : ""}`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
