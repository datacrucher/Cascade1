"use client";

import { State, TriggerKind } from "@cascade/shared";
import { Background, BackgroundVariant, MarkerType, ReactFlow, type Edge } from "@xyflow/react";
import { useMemo } from "react";
import { depEdgeId, useCascade, watchEdgeId } from "@/lib/cascade";
import { commitmentLabel } from "@/lib/format";
import type { Snapshot } from "@/lib/snapshot";
import { CascadeEdge, EDGE_COLORS, type CascadeEdgeType } from "./CascadeEdge";
import { ProjectNode, type ProjectNodeType } from "./ProjectNode";

const nodeTypes = { project: ProjectNode };
const edgeTypes = { cascade: CascadeEdge };
const COL = 440; // 140px between 300px nodes: room for the "C#1 reacts to B#1" label
const ROW = 290;

/** Layered layout: upstream projects on top, dependents below (depth = longest dependency chain). */
function layout(s: Snapshot): Record<number, { x: number; y: number }> {
  const depth: Record<number, number> = {};
  const visit = (id: number, seen = new Set<number>()): number => {
    if (depth[id] !== undefined) return depth[id];
    if (seen.has(id)) return 0; // dependency cycle: stop
    seen.add(id);
    const p = s.projects.find((x) => x.id === id);
    const d = p && p.dependencies.length ? 1 + Math.max(...p.dependencies.map((u) => visit(u, seen))) : 0;
    depth[id] = d;
    return d;
  };
  s.projects.forEach((p) => visit(p.id));
  const layers: Record<number, number[]> = {};
  s.projects.forEach((p) => (layers[depth[p.id]] ??= []).push(p.id));
  const pos: Record<number, { x: number; y: number }> = {};
  Object.entries(layers).forEach(([d, ids]) =>
    ids.forEach((id, i) => (pos[id] = { x: (i - (ids.length - 1) / 2) * COL, y: Number(d) * ROW })),
  );
  return pos;
}

function aggregate(states: (number | undefined)[]): number | undefined {
  if (states.includes(State.CLAIMED)) return State.CLAIMED;
  if (states.includes(State.TRIGGERED)) return State.TRIGGERED;
  if (states.includes(State.EXECUTED)) return State.EXECUTED;
  if (states.includes(State.ACTIVE)) return State.ACTIVE;
  return states.length ? states[0] : undefined;
}

export function EcosystemGraph() {
  const { snapshot, displayState, pulses, activeEdges } = useCascade();

  const { nodes, edges } = useMemo(() => {
    if (!snapshot) return { nodes: [] as ProjectNodeType[], edges: [] as Edge[] };
    const pos = layout(snapshot);

    const nodes: ProjectNodeType[] = snapshot.projects.map((p) => {
      const own = snapshot.commitments.filter((c) => c.ownerProject === p.id);
      const shown = own.map((c) => ({ id: c.id, label: commitmentLabel(snapshot, c.id), state: displayState(c.id) }));
      const escrow = own
        .filter((c) => {
          const st = displayState(c.id);
          return st !== State.EXECUTED && st !== State.REFUNDED;
        })
        .reduce((sum, c) => sum + c.amount, 0n);
      return {
        id: String(p.id),
        type: "project",
        position: pos[p.id],
        data: { project: p, state: aggregate(shown.map((c) => c.state)), escrow, commitments: shown, pulse: pulses[p.id] },
        draggable: false,
      };
    });

    const edges: CascadeEdgeType[] = [];
    for (const p of snapshot.projects) {
      for (const up of p.dependencies) {
        const id = depEdgeId(up, p.id);
        edges.push({
          id,
          source: String(up),
          target: String(p.id),
          sourceHandle: "b",
          targetHandle: "t",
          type: "cascade",
          data: { kind: "dep", active: activeEdges[id] },
          markerEnd: { type: MarkerType.ArrowClosed, color: activeEdges[id] ? EDGE_COLORS.dep.hot : EDGE_COLORS.dep.base, width: 16, height: 16 },
        });
      }
    }
    // "reacts to" edges: a commitment watching another project's commitment execution
    const seen = new Map<string, string[]>();
    for (const c of snapshot.commitments) {
      if (c.trigger.kind !== TriggerKind.COMMITMENT_EXECUTED) continue;
      const src = snapshot.commitments.find((x) => x.id === c.trigger.sourceCommitmentId);
      if (!src || src.ownerProject === c.ownerProject) continue;
      const id = watchEdgeId(src.ownerProject, c.ownerProject);
      const label = `${commitmentLabel(snapshot, c.id)} reacts to ${commitmentLabel(snapshot, src.id)}`;
      seen.set(id, [...(seen.get(id) ?? []), label]);
    }
    for (const [id, labels] of seen) {
      const [, s, t] = id.split("-").map(Number);
      const leftToRight = (pos[s]?.x ?? 0) <= (pos[t]?.x ?? 0);
      edges.push({
        id,
        source: String(s),
        target: String(t),
        sourceHandle: leftToRight ? "rs" : "ls",
        targetHandle: leftToRight ? "lt" : "rt",
        type: "cascade",
        data: { kind: "watch", active: activeEdges[id], label: labels.join(" · ") },
        markerEnd: { type: MarkerType.ArrowClosed, color: activeEdges[id] ? EDGE_COLORS.watch.hot : EDGE_COLORS.watch.base, width: 16, height: 16 },
      });
    }
    return { nodes, edges };
  }, [snapshot, displayState, pulses, activeEdges]);

  return (
    <ReactFlow
      key={nodes.length}
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      fitView
      fitViewOptions={{ padding: 0.2 }}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      zoomOnScroll={false}
      minZoom={0.3}
      colorMode="light"
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} color="#d4d4d8" gap={20} size={1} />
    </ReactFlow>
  );
}
