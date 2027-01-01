import { Crop, Scissors, Sparkles } from "lucide-react";
import type { ClipModel } from "../types";

interface Props {
  clip: ClipModel;
  onPatch: (patch: Partial<ClipModel>) => void;
}

export function StyleTab({ clip, onPatch }: Props) {
  return (
    <div className="space-y-5">
      {/* Framing */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Crop className="w-3.5 h-3.5 text-cyan-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            9:16 Framing
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => onPatch({ crop_mode: "crop" })}
            className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition ${
              clip.crop_mode === "crop"
                ? "border-cyan-500 bg-cyan-500/15 text-white"
                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white"
            }`}
          >
            Fill & Crop
          </button>
          <button
            onClick={() => onPatch({ crop_mode: "blur" })}
            className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition ${
              clip.crop_mode === "blur"
                ? "border-cyan-500 bg-cyan-500/15 text-white"
                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:text-white"
            }`}
          >
            Blur Fit
          </button>
        </div>

        {clip.crop_mode === "crop" && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-300">Horizontal Pan</span>
              <span className="font-mono text-cyan-300">
                {clip.crop_x === 0 ? "Center" : clip.crop_x < 0 ? "Left" : "Right"} ({clip.crop_x.toFixed(2)})
              </span>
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
            <button
              onClick={() => onPatch({ crop_x: 0 })}
              className="text-[11px] text-zinc-400 hover:text-white"
            >
              Reset to center
            </button>
          </div>
        )}
      </div>

      {/* Hook Text Overlay */}
      <div className="space-y-3 pt-2 border-t border-zinc-800/80">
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
          <button
            onClick={() => onPatch({ hook_visible: !(clip.hook_visible ?? true) })}
            className={`w-10 h-5 rounded-full transition relative ${
              (clip.hook_visible ?? true) ? "bg-cyan-600" : "bg-zinc-700"
            }`}
            title="Hook preview visibility"
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                (clip.hook_visible ?? true) ? "left-5.5" : "left-0.5"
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
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[10px] text-zinc-500">
            Start
            <input
              type="number"
              min={clip.start_time}
              max={clip.end_time}
              step={0.1}
              value={Number((clip.hook_start_time ?? clip.start_time).toFixed(2))}
              onChange={(event) => onPatch({ hook_start_time: Number(event.target.value) })}
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
            />
          </label>
          <label className="space-y-1 text-[10px] text-zinc-500">
            End
            <input
              type="number"
              min={clip.start_time}
              max={clip.end_time}
              step={0.1}
              value={Number((clip.hook_end_time ?? Math.min(clip.end_time, clip.start_time + clip.hook_duration)).toFixed(2))}
              onChange={(event) => onPatch({ hook_end_time: Number(event.target.value) })}
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {([
            ["hook_canvas_x", "X"],
            ["hook_canvas_y", "Y"],
            ["hook_canvas_width", "Width"],
            ["hook_canvas_height", "Height"],
          ] as const).map(([field, label]) => (
            <label key={field} className="space-y-1 text-[10px] text-zinc-500">
              {label}
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={clip[field] ?? (field === "hook_canvas_x" ? 0.1 : field === "hook_canvas_y" ? 0.12 : field === "hook_canvas_width" ? 0.8 : 0.12)}
                onChange={(event) => onPatch({ [field]: Number(event.target.value) } as Partial<ClipModel>)}
                className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
              />
            </label>
          ))}
          <label className="space-y-1 text-[10px] text-zinc-500">
            Rotation
            <input
              type="number"
              min={-180}
              max={180}
              step={1}
              value={clip.hook_rotation ?? 0}
              onChange={(event) => onPatch({ hook_rotation: Number(event.target.value) })}
              className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
            />
          </label>
        </div>
      </div>

      {/* Auto-trim pauses */}
      <div className="space-y-3 pt-2 border-t border-zinc-800/80">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scissors className="w-3.5 h-3.5 text-emerald-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Auto-Trim Pauses (Export)
            </h3>
          </div>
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
        <p className="text-[11px] text-zinc-500 leading-relaxed">
          Automatically jump-cuts silences longer than the threshold when exporting MP4 using Whisper word timestamps.
        </p>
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
      <div className="space-y-2 pt-2 border-t border-zinc-800/80">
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
