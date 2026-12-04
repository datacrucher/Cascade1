"use client";

import { State } from "@cascade/shared";
import { useState } from "react";
import { CommitmentsTable } from "@/components/CommitmentsTable";
import { Icon } from "@/components/icons";
import { ButtonLink, Card, EmptyState, Page, PageHeader } from "@/components/ui";
import { useCascade } from "@/lib/cascade";

const FILTERS: { key: string; label: string; match: (s?: number) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "active", label: "Active", match: (s) => s === State.ACTIVE },
  { key: "triggered", label: "Triggered", match: (s) => s === State.TRIGGERED },
  { key: "review", label: "In review", match: (s) => s === State.CLAIMED },
  { key: "executed", label: "Executed", match: (s) => s === State.EXECUTED },
  { key: "closed", label: "Expired / refunded", match: (s) => s === State.EXPIRED || s === State.REFUNDED },
];

export default function CommitmentsPage() {
  const { snapshot, displayState } = useCascade();
  const [filter, setFilter] = useState("all");
  const all = [...(snapshot?.commitments ?? [])].reverse();
  const active = FILTERS.find((f) => f.key === filter)!;
  const rows = all.filter((c) => active.match(displayState(c.id)));

  return (
    <Page>
      <PageHeader
        title="Commitments"
        description="Every WHEN / IF / THEN rule, with the escrow it holds and where it is in its lifecycle."
        actions={
          <ButtonLink href="/commitments/new">
            <Icon name="plus" className="h-4 w-4" />
            New commitment
          </ButtonLink>
        }
      />

      <Card>
        <div role="group" aria-label="Filter commitments by status" className="flex gap-1 overflow-x-auto border-b border-zinc-200 px-3">
          {FILTERS.map((f) => {
            const count = all.filter((c) => f.match(displayState(c.id))).length;
            const on = f.key === filter;
            return (
              <button
                key={f.key}
                type="button"
                aria-pressed={on}
                onClick={() => setFilter(f.key)}
                className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-[13px] font-medium transition-colors ${
                  on ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {f.label}
                <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${on ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600"}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        <CommitmentsTable
          commitments={rows}
          empty={
            <EmptyState
              title={filter === "all" ? "No commitments yet" : `No ${active.label.toLowerCase()} commitments`}
              body={filter === "all" ? "Commitments you and other maintainers create appear here." : undefined}
            />
          }
        />
      </Card>
    </Page>
  );
}
