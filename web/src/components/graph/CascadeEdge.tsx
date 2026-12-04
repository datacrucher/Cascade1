"use client";

import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";

export type CascadeEdgeData = { kind: "dep" | "watch"; active?: boolean; label?: string };
export type CascadeEdgeType = Edge<CascadeEdgeData, "cascade">;

export const EDGE_COLORS = {
  dep: { base: "#d4d4d8", hot: "#d97706" },
  watch: { base: "#a5b4fc", hot: "#4f46e5" },
};

/** Dependency edge (solid) or "reacts to" edge (dashed). Small dots travel along it while a cascade step crosses. */
export function CascadeEdge(props: EdgeProps<CascadeEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd } = props;
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const watch = data?.kind === "watch";
  const active = !!data?.active;
  const { base, hot } = EDGE_COLORS[watch ? "watch" : "dep"];

  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: active ? hot : base,
          strokeWidth: active ? 2.5 : 1.75,
          strokeDasharray: watch ? "6 5" : undefined,
          transition: "stroke 300ms, stroke-width 300ms",
        }}
      />
      {active &&
        [0, 1, 2].map((i) => (
          <circle key={i} r={3.5} fill={hot}>
            <animateMotion dur="1.2s" repeatCount="indefinite" begin={`${i * 0.4}s`} path={path} />
          </circle>
        ))}
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className="nodrag nopan pointer-events-none absolute rounded-md border border-indigo-100 bg-white px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 shadow-xs"
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
