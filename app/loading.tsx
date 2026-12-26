export default function Loading() {
  return (
    <div className="min-h-screen bg-[#09090b] text-white flex flex-col items-center justify-center gap-4">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-lg font-bold text-emerald-400">
        JP
      </div>
      <div className="flex items-center gap-2 text-sm text-zinc-400">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-zinc-600 border-t-emerald-400" />
        Loading Journal-Pro...
      </div>
    </div>
  );
}
