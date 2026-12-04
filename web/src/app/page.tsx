"use client";

import { State } from "@cascade/shared";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ActivityList, AdapterStatus } from "@/components/ActivityFeed";
import { CommitmentsTable } from "@/components/CommitmentsTable";
import { GraphLegend } from "@/components/graph/GraphLegend";
import { Icon } from "@/components/icons";
import { ButtonLink, Card, CardHeader, EmptyState, Page, PageHeader, Stat } from "@/components/ui";
import { useCascade } from "@/lib/cascade";
import { formatUsdc } from "@/lib/format";
import { isLive } from "@/lib/snapshot";

// The graph library is only needed here, in the browser: load it after the page shell.
const EcosystemGraph = dynamic(() => import("@/components/graph/EcosystemGraph").then((m) => m.EcosystemGraph), { ssr: false });

export default function Overview() {
  const { snapshot, loading, snapshotError, displayState } = useCascade();
  const commitments = snapshot?.commitments ?? [];
  const stateOf = (id: number) => displayState(id);

  const live = commitments.filter((c) => {
    const s = stateOf(c.id);
    return s !== undefined && isLive(s);
  });
  const escrowed = live.reduce((sum, c) => sum + c.amount, 0n);
  const openBounties = commitments.filter((c) => {
    const s = stateOf(c.id);
    return c.condition.requiresClaim && (s === State.TRIGGERED || s === State.CLAIMED);
  }).length;
  const paid = commitments.filter((c) => stateOf(c.id) === State.EXECUTED);
  const paidTotal = paid.reduce((sum, c) => sum + c.amount, 0n);

  return (
    <Page>
      <PageHeader
        title="Overview"
        description="Dependencies, escrowed commitments and upstream events across the ecosystem."
        actions={
          <ButtonLink href="/commitments/new">
            <Icon name="plus" className="h-4 w-4" />
            New commitment
          </ButtonLink>
        }
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="In escrow" value={snapshot ? formatUsdc(escrowed) : "–"} hint={`${live.length} live commitment${live.length === 1 ? "" : "s"}`} />
        <Stat label="Projects" value={snapshot?.projects.length ?? "–"} hint="Registered on-chain" />
        <Stat label="Open bounties" value={snapshot ? openBounties : "–"} hint="Waiting for a fix or review" />
        <Stat label="Paid out" value={snapshot ? formatUsdc(paidTotal) : "–"} hint={`${paid.length} executed`} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="overflow-hidden">
          <CardHeader title="Ecosystem" actions={<GraphLegend />} />
          <div className="relative h-[480px] bg-zinc-50/40">
            {loading && <div className="absolute inset-0 flex items-center justify-center text-sm text-zinc-500">Loading ecosystem…</div>}
            {snapshotError && (
              <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-red-700">
                Can&apos;t read the chain: {snapshotError.message}. Check that the RPC is reachable and the contracts are deployed.
              </div>
            )}
            <EcosystemGraph />
          </div>
        </Card>

        <Card className="flex max-h-[533px] flex-col overflow-hidden">
          <CardHeader
            title="Activity"
            actions={
              <>
                <AdapterStatus />
                <Link href="/activity" className="text-xs font-medium text-zinc-500 hover:text-zinc-900">
                  View all
                </Link>
              </>
            }
          />
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ActivityList limit={40} />
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Commitments"
          actions={
            <Link href="/commitments" className="text-xs font-medium text-zinc-500 hover:text-zinc-900">
              View all
            </Link>
          }
        />
        <CommitmentsTable
          commitments={[...commitments].reverse().slice(0, 8)}
          empty={
            loading ? (
              <p className="px-5 py-8 text-center text-sm text-zinc-500">Loading commitments…</p>
            ) : (
            <EmptyState
              title="No commitments yet"
              body="Create a commitment to escrow funds against an upstream event."
              action={<ButtonLink href="/commitments/new" variant="secondary">New commitment</ButtonLink>}
            />
            )
          }
        />
      </Card>
    </Page>
  );
}
