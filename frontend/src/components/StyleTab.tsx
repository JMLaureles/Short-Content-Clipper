import { ArrowLeftRight, Crop, Plus, Scissors, Sparkles, Trash2 } from "lucide-react";
import { ASPECT_PRESETS } from "../constants/captionTemplates";
import { formatTime } from "../constants/defaults";
import type { ClipModel } from "../types";

interface Props {
  clip: ClipModel;
  currentTime: number;
  videoDuration: number;
  onPatch: (patch: Partial<ClipModel>) => void;
}

export function StyleTab({ clip, currentTime, videoDuration, onPatch }: Props) {
  const applyPreset = (presetId: string, width: number, height: number) => {
    onPatch({ aspect_preset: presetId, output_width: width, output_height: height });
  };

  const clampEven = (n: number) => {
    const clamped = Math.max(320, Math.min(3840, Math.round(n)));
    return clamped - (clamped % 2);
  };

  const segments = clip.segments?.length ? clip.segments : [{ start: clip.start_time, end: clip.end_time }];

  const addJumpCutAtPlayhead = () => {
    const idx = segments.findIndex((s) => currentTime > s.start + 0.8 && currentTime < s.end - 0.8);
    if (idx === -1) return;
    const seg = segments[idx];
    const gapStart = Number(Math.max(seg.start + 0.4, currentTime - 0.5).toFixed(2));
    const gapEnd = Number(Math.min(seg.end - 0.4, currentTime + 0.5).toFixed(2));
    const next = [
      ...segments.slice(0, idx),
      { start: seg.start, end: gapStart },
      { start: gapEnd, end: seg.end },
      ...segments.slice(idx + 1),
    ];
    onPatch({ segments: next });
  };

  const removeSegment = (idx: number) => {
    if (segments.length <= 1) return;
    const next = segments.filter((_, i) => i !== idx);
    onPatch({
      segments: next,
      start_time: next[0].start,
      end_time: next[next.length - 1].end,
    });
  };

  return (
    <div className="space-y-5">
      {/* Aspect Ratio & Custom Dimensions */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crop className="w-3.5 h-3.5 text-violet-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Aspect Ratio & Size
            </h3>
          </div>
          <span className="font-mono text-[10px] text-zinc-400">
            {clip.output_width}×{clip.output_height}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {ASPECT_PRESETS.map((p) => {
            const active =
              clip.aspect_preset === p.id ||
              (clip.output_width === p.width && clip.output_height === p.height);
            return (
              <button
                key={p.id}
                onClick={() => applyPreset(p.id, p.width, p.height)}
                className={`rounded-xl border px-2 py-2 text-center transition ${
                  active
                    ? "border-violet-500 bg-violet-500/15 text-white"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white"
                }`}
              >
                <div className="text-xs font-semibold">{p.label}</div>
                <div className="text-[9px] text-zinc-500">{p.subtitle}</div>
              </button>
            );
          })}
          <button
            onClick={() => onPatch({ aspect_preset: "custom" })}
            className={`rounded-xl border px-2 py-2 text-center transition ${
              clip.aspect_preset === "custom"
                ? "border-violet-500 bg-violet-500/15 text-white"
                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white"
            }`}
          >
            <div className="text-xs font-semibold">Custom</div>
            <div className="text-[9px] text-zinc-500">W × H</div>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1">
            <label className="block text-[10px] text-zinc-500 mb-0.5">Width (px)</label>
            <input
              type="number"
              min={320}
              max={3840}
              step={2}
              value={clip.output_width}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (!Number.isNaN(val)) {
                  onPatch({ aspect_preset: "custom", output_width: clampEven(val) });
                }
              }}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-mono text-white focus:border-violet-500 focus:outline-none"
            />
          </div>
          <button
            onClick={() =>
              onPatch({
                aspect_preset: "custom",
                output_width: clip.output_height,
                output_height: clip.output_width,
              })
            }
            title="Swap width and height"
            className="mt-4 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 p-1.5 text-zinc-400 hover:text-white"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>
          <div className="flex-1">
            <label className="block text-[10px] text-zinc-500 mb-0.5">Height (px)</label>
            <input
              type="number"
              min={320}
              max={3840}
              step={2}
              value={clip.output_height}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (!Number.isNaN(val)) {
                  onPatch({ aspect_preset: "custom", output_height: clampEven(val) });
                }
              }}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-mono text-white focus:border-violet-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Framing Mode + 2D Pan */}
      <div className="space-y-3 pt-2 border-t border-zinc-800/80">
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => onPatch({ crop_mode: "crop" })}
            className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
              clip.crop_mode === "crop"
                ? "border-cyan-500 bg-cyan-500/15 text-white"
                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white"
            }`}
          >
            Fill & Crop
          </button>
          <button
            onClick={() => onPatch({ crop_mode: "blur" })}
            className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
              clip.crop_mode === "blur"
                ? "border-cyan-500 bg-cyan-500/15 text-white"
                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white"
            }`}
          >
            Blur Fit
          </button>
        </div>

        {clip.crop_mode === "crop" && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-2.5">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-zinc-300">Horizontal Pan</span>
                <span className="font-mono text-cyan-300">{clip.crop_x.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={clip.crop_x}
                onChange={(e) => onPatch({ crop_x: parseFloat(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-zinc-300">Vertical Pan</span>
                <span className="font-mono text-cyan-300">{(clip.crop_y ?? 0).toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={clip.crop_y ?? 0}
                onChange={(e) => onPatch({ crop_y: parseFloat(e.target.value) })}
                className="w-full"
              />
            </div>
            <button
              onClick={() => onPatch({ crop_x: 0, crop_y: 0 })}
              className="text-[11px] text-zinc-400 hover:text-white"
            >
              Reset to center
            </button>
          </div>
        )}
      </div>

      {/* Multi-Segment Jump Cuts */}
      <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scissors className="w-3.5 h-3.5 text-emerald-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Jump-Cut Segments ({segments.length})
            </h3>
          </div>
          <button
            onClick={addJumpCutAtPlayhead}
            title="Remove a 1s gap at the current playhead"
            className="flex items-center gap-1 rounded-md bg-zinc-800 hover:bg-zinc-700 px-2 py-0.5 text-[10px] text-zinc-200"
          >
            <Plus className="w-3 h-3" />
            Cut @ Playhead
          </button>
        </div>
        <div className="space-y-1.5">
          {segments.map((seg, idx) => (
            <div key={idx} className="flex items-center gap-1.5 text-[11px] font-mono">
              <span className="text-zinc-500 w-5">#{idx + 1}</span>
              <input
                type="number"
                step={0.1}
                min={0}
                max={Math.max(0, seg.end - 0.2)}
                value={Number(seg.start.toFixed(2))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isNaN(v) && v >= 0 && v < seg.end - 0.2) {
                    const next = segments.map((s, i) => (i === idx ? { ...s, start: v } : s));
                    onPatch({ segments: next, start_time: next[0].start });
                  }
                }}
                className="w-16 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-center text-white"
              />
              <span className="text-zinc-600">–</span>
              <input
                type="number"
                step={0.1}
                min={seg.start + 0.2}
                max={Math.max(videoDuration, seg.end)}
                value={Number(seg.end.toFixed(2))}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!Number.isNaN(v) && v > seg.start + 0.2) {
                    const next = segments.map((s, i) => (i === idx ? { ...s, end: v } : s));
                    onPatch({ segments: next, end_time: next[next.length - 1].end });
                  }
                }}
                className="w-16 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-center text-white"
              />
              <span className="text-zinc-500 flex-1 text-right">
                {formatTime(seg.end - seg.start, true)}
              </span>
              {segments.length > 1 && (
                <button
                  onClick={() => removeSegment(idx)}
                  className="text-zinc-500 hover:text-rose-400 p-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Hook Text Overlay */}
      <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Opening Hook Text
            </h3>
          </div>
          <button
            onClick={() => onPatch({ hook_enabled: !clip.hook_enabled })}
            className={`w-10 h-5 rounded-full transition relative ${
              clip.hook_enabled ? "bg-amber-500" : "bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                clip.hook_enabled ? "left-5.5" : "left-0.5"
              }`}
            />
          </button>
        </div>

        <input
          value={clip.hook_text}
          onChange={(e) => onPatch({ hook_text: e.target.value })}
          placeholder="e.g. Nobody talks about this mistake..."
          className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
        />

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-zinc-400">Visible duration</span>
            <span className="font-mono text-amber-300">{clip.hook_duration.toFixed(1)}s</span>
          </div>
          <input
            type="range"
            min={1}
            max={8}
            step={0.5}
            value={clip.hook_duration}
            onChange={(e) => onPatch({ hook_duration: parseFloat(e.target.value) })}
            className="w-full"
          />
        </div>
      </div>

      {/* Auto-trim pauses */}
      <div className="space-y-2 pt-2 border-t border-zinc-800/80">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Auto-Trim Pauses (Export)
          </span>
          <button
            onClick={() => onPatch({ auto_trim_pauses: !clip.auto_trim_pauses })}
            className={`w-10 h-5 rounded-full transition relative ${
              clip.auto_trim_pauses ? "bg-emerald-500" : "bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                clip.auto_trim_pauses ? "left-5.5" : "left-0.5"
              }`}
            />
          </button>
        </div>
        {clip.auto_trim_pauses && (
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-zinc-400">Silence threshold</span>
              <span className="font-mono text-emerald-300">{clip.pause_threshold.toFixed(2)}s</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.0}
              step={0.05}
              value={clip.pause_threshold}
              onChange={(e) => onPatch({ pause_threshold: parseFloat(e.target.value) })}
              className="w-full"
            />
          </div>
        )}
      </div>

      {/* Clip Title */}
      <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-300">
          Clip Title
        </label>
        <input
          value={clip.title}
          onChange={(e) => onPatch({ title: e.target.value })}
          className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
        />
      </div>
    </div>
  );
}
