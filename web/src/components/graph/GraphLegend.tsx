/** Legend for the graph card header. */
export function GraphLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
      <Legend dot="bg-zinc-400" label="Active" />
      <Legend dot="bg-amber-500" label="Triggered" />
      <Legend dot="bg-blue-500" label="In review" />
      <Legend dot="bg-emerald-500" label="Executed" />
      <span className="flex items-center gap-1.5">
        <span className="w-5 border-t-2 border-dashed border-indigo-300" /> Reacts to
      </span>
    </div>
  );
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
