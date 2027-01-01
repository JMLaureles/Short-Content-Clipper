import { CheckSquare, Plus, Sparkles, Square, Trash2 } from "lucide-react";
import { LAYER_COLORS, formatTime } from "../constants/defaults";
import type { ClipModel, HighlightAnalysisStatus } from "../types";

interface Props {
  clips: ClipModel[];
  activeClipId: string | null;
  fallbackStatus: HighlightAnalysisStatus;
  shortfallNotice: string | null;
  onSelect: (clipId: string) => void;
  onToggleEnabled: (clip: ClipModel) => void;
  onDelete: (clip: ClipModel) => void;
  onAddManual: () => void;
}

export function ClipsPanel({
  clips,
  activeClipId,
  fallbackStatus,
  shortfallNotice,
  onSelect,
  onToggleEnabled,
  onDelete,
  onAddManual,
}: Props) {
  return (
    <aside className="flex flex-col h-full min-h-0 overflow-hidden border-r border-zinc-800/80 bg-zinc-950/90">
      <div className="shrink-0 flex items-center justify-between px-3.5 py-3 border-b border-zinc-800/80">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-violet-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Clip Layers ({clips.length})
          </h2>
        </div>
        <button
          onClick={onAddManual}
          title="Add manual clip layer"
          className="flex items-center gap-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2 py-1 text-[11px] font-medium text-zinc-200 transition"
        >
          <Plus className="w-3 h-3" />
          Add
        </button>
      </div>
      {fallbackStatus.startsWith("fallback_") && (
        <div className="mx-3 mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[10px] leading-relaxed text-amber-200">
          {fallbackStatus === "fallback_no_transcript"
            ? "Time-based fallback clips. Transcript-based AI highlight analysis was not performed."
            : "Time-based fallback clips. Transcript analysis returned no usable clip candidates."}
        </div>
      )}
      {shortfallNotice && (
        <div className="mx-3 mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[10px] leading-relaxed text-amber-200">
          {shortfallNotice}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
        {clips.length === 0 && (
          <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            No clips yet. Click <strong>Add</strong> to create a manual layer.
          </div>
        )}

        {clips.map((clip, idx) => {
          const isActive = clip.id === activeClipId;
          const color = LAYER_COLORS[idx % LAYER_COLORS.length];
          const dur = Math.max(0, clip.end_time - clip.start_time);

          return (
            <div
              key={clip.id}
              onClick={() => onSelect(clip.id)}
              className={`group rounded-xl border p-3 cursor-pointer transition ${
                isActive
                  ? "border-violet-500/70 bg-violet-500/10 shadow-[0_0_0_1px_rgba(139,92,246,0.2)]"
                  : "border-zinc-800/90 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                    Layer {idx + 1}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span className="rounded-md bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                    {clip.score}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleEnabled(clip);
                    }}
                    title="Include in batch export"
                    className="p-0.5 text-zinc-400 hover:text-white"
                  >
                    {clip.enabled ? (
                      <CheckSquare className="w-3.5 h-3.5 text-violet-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(clip);
                    }}
                    title="Delete clip layer"
                    className="p-0.5 text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <h3 className="mt-1.5 text-sm font-medium text-white line-clamp-1">{clip.title}</h3>

              <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-400 font-mono">
                <span>
                  {formatTime(clip.start_time, true)} – {formatTime(clip.end_time, true)}
                </span>
                <span className="text-zinc-600">•</span>
                <span className="text-zinc-300">{dur.toFixed(1)}s</span>
              </div>

              {clip.hook_text && (
                <p className="mt-1.5 text-[11px] text-amber-300/90 line-clamp-1 italic">
                  “{clip.hook_text}”
                </p>
              )}

              {clip.reason && (
                <p className="mt-1 text-[11px] text-zinc-500 line-clamp-2 leading-relaxed">
                  {clip.reason}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
