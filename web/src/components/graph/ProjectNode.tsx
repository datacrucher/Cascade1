"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { AnimatePresence, motion, useAnimationControls } from "framer-motion";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import type { Pulse } from "@/lib/cascade";
import { STATE_META, formatUsdc, repoPath } from "@/lib/format";
import type { Project } from "@/lib/snapshot";

export type ProjectNodeData = {
  project: Project;
  state?: number;
  escrow: bigint;
  commitments: { id: number; label: string; state?: number }[];
  pulse?: Pulse;
};
export type ProjectNodeType = Node<ProjectNodeData, "project">;

const RING: Record<string, string> = {
  critical: "0 0 0 6px rgba(220, 38, 38, 0.22)",
  trigger: "0 0 0 6px rgba(217, 119, 6, 0.24)",
  claim: "0 0 0 6px rgba(37, 99, 235, 0.2)",
  success: "0 0 0 6px rgba(5, 150, 105, 0.24)",
  info: "0 0 0 5px rgba(113, 113, 122, 0.16)",
};

const hidden = "!h-2 !w-2 !border-0 !bg-transparent";

/** Fixed-size node (no layout shift). Border follows the most urgent commitment state; a soft ring pulses on each cascade step. */
export function ProjectNode({ data }: NodeProps<ProjectNodeType>) {
  const { project, state, escrow, commitments, pulse } = data;
  const meta = state !== undefined ? STATE_META[state] : undefined;
  const controls = useAnimationControls();
  const ring = useAnimationControls();
  const [critical, setCritical] = useState(false);

  useEffect(() => {
    if (!pulse) return;
    void controls.start({ scale: [1, 1.025, 1], transition: { duration: 0.5, ease: "easeOut" } });
    void ring.start({ opacity: [0, 1, 0], transition: { duration: 1.4, ease: "easeOut" } });
    if (pulse.tone === "critical") {
      setCritical(true);
      const t = setTimeout(() => setCritical(false), 6_000);
      return () => clearTimeout(t);
    }
  }, [pulse, controls, ring]);

  return (
    <motion.div animate={controls} className="relative h-[172px] w-[300px]" data-project={project.name} data-state={meta?.key ?? "NONE"}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={ring}
        className="pointer-events-none absolute inset-0 rounded-xl"
        style={{ boxShadow: RING[pulse?.tone ?? "info"] }}
      />
      <div
        className={`flex h-full w-full flex-col rounded-xl border-2 bg-white px-4 py-3.5 shadow-xs transition-colors duration-500 ${
          meta ? meta.border : "border-zinc-200"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold text-zinc-900">{project.name}</div>
            <a
              href={project.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="nodrag nopan mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-500 hover:text-zinc-900"
            >
              <Icon name="github" className="h-3 w-3 shrink-0" />
              <span className="truncate">{repoPath(project.repoUrl)}</span>
            </a>
          </div>
          {meta && (
            <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${meta.badge}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
              {meta.label}
            </span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 divide-x divide-zinc-100 rounded-lg border border-zinc-100 bg-zinc-50/70 py-1.5">
          <Stat label="Escrow" value={formatUsdc(escrow).replace(" USDC", "")} />
          <Stat label="Commitments" value={String(commitments.length)} />
          <Stat label="Approvals" value={`${project.threshold} of ${project.maintainers.length}`} />
        </div>

        <div className="mt-auto flex h-6 gap-1.5 overflow-hidden">
          {commitments.map((c) => {
            const m = c.state !== undefined ? STATE_META[c.state] : undefined;
            return (
              <Link
                key={c.id}
                href={`/commitments/${c.id}`}
                data-commitment={c.label}
                data-state={m?.key ?? "NONE"}
                className="nodrag nopan inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-400"
              >
                <span className={`h-1.5 w-1.5 rounded-full transition-colors duration-500 ${m?.dot ?? "bg-zinc-300"}`} />
                {c.label}
              </Link>
            );
          })}
          {!commitments.length && <span className="self-center text-xs text-zinc-400">No commitments</span>}
        </div>
      </div>

      <AnimatePresence>
        {critical && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-medium text-white shadow-sm"
          >
            <Icon name="alert" className="h-3 w-3" />
            Critical release
          </motion.div>
        )}
      </AnimatePresence>

      <Handle type="target" position={Position.Top} id="t" className={hidden} />
      <Handle type="source" position={Position.Bottom} id="b" className={hidden} />
      <Handle type="source" position={Position.Right} id="rs" className={hidden} />
      <Handle type="target" position={Position.Left} id="lt" className={hidden} />
      <Handle type="source" position={Position.Left} id="ls" className={hidden} />
      <Handle type="target" position={Position.Right} id="rt" className={hidden} />
    </motion.div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-2 text-center">
      <div className="truncate text-sm font-semibold text-zinc-900 tabular-nums">{value}</div>
      <div className="text-[11px] text-zinc-500">{label}</div>
    </div>
  );
}
