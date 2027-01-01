import { useMemo } from "react";
import { Plus, RotateCcw, Split, Trash2, Type } from "lucide-react";
import { CAPTION_TEMPLATES, getCaptionTemplate } from "../constants/captionTemplates";
import { formatTime } from "../constants/defaults";
import type { CaptionCue, CaptionOverride, ClipModel } from "../types";

interface Props {
  clip: ClipModel;
  cues: CaptionCue[];
  duration: number;
  currentTime: number;
  onSelectTemplate: (templateId: string) => void;
  onUpdateOverrides: (overrides: CaptionOverride) => void;
  onCuesChange: (cues: CaptionCue[]) => void;
  onSeek: (time: number) => void;
}

export function CaptionsTab({
  clip,
  cues,
  duration,
  currentTime,
  onSelectTemplate,
  onUpdateOverrides,
  onCuesChange,
  onSeek,
}: Props) {
  const activeTemplate = getCaptionTemplate(clip.caption_template_id);
  const clipCues = useMemo(
    () => cues
      .filter((cue) => {
        const mid = (cue.start + cue.end) / 2;
        return mid >= clip.start_time && mid <= clip.end_time;
      })
      .sort((a, b) => a.start - b.start),
    [cues, clip.start_time, clip.end_time]
  );

  const overrides = clip.caption_overrides;
  const nextCueId = Math.min(0, ...cues.map((cue) => cue.id ?? 0)) - 1;

  const resetStyle = () => {
    onUpdateOverrides({ ...overrides, uppercase: null, words_per_line: null });
  };

  const addCue = () => {
    const start = Math.max(0, Math.min(currentTime, Math.max(0, duration - 0.5)));
    const end = Math.min(duration, start + 1);
    if (end > start) {
      onCuesChange(
        [...cues, { id: nextCueId, start, end, text: "New caption" }].sort(
          (a, b) => a.start - b.start
        )
      );
    }
  };

  const splitCue = (cue: CaptionCue) => {
    const words = cue.text.trim().split(/\s+/);
    if (words.length < 2 || cue.end - cue.start < 0.1) return;
    const splitAt = Math.ceil(words.length / 2);
    const firstText = words.slice(0, splitAt).join(" ");
    const secondText = words.slice(splitAt).join(" ");
    const splitTime = cue.start + (cue.end - cue.start) * (firstText.length / cue.text.length);
    if (splitTime <= cue.start || splitTime >= cue.end) return;
    onCuesChange(
      cues.flatMap((item) =>
        item.id === cue.id
          ? [
              { ...item, end: splitTime, text: firstText },
              { id: nextCueId, start: splitTime, end: cue.end, text: secondText },
            ]
          : [item]
      )
    );
  };

  const mergeCueWithNext = (cue: CaptionCue) => {
    const index = clipCues.findIndex((item) => item.id === cue.id);
    const next = clipCues[index + 1];
    if (!next) return;
    onCuesChange(
      cues
        .filter((item) => item.id !== next.id)
        .map((item) =>
          item.id === cue.id
            ? { ...item, end: Math.max(item.end, next.end), text: `${item.text} ${next.text}`.trim() }
            : item
        )
    );
  };

  const uppercase =
    overrides.uppercase !== null && overrides.uppercase !== undefined
      ? overrides.uppercase
      : activeTemplate.uppercase;
  const wordsPerLine = overrides.words_per_line ?? activeTemplate.wordsPerLine;

  return (
    <div className="space-y-5">
      {/* Templates */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <Type className="w-3.5 h-3.5 text-violet-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Caption Templates
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {CAPTION_TEMPLATES.map((tpl) => {
            const selected = tpl.id === clip.caption_template_id;
            return (
              <button
                key={tpl.id}
                onClick={() => onSelectTemplate(tpl.id)}
                className={`rounded-xl border p-2.5 text-left transition ${
                  selected
                    ? "border-violet-500 bg-violet-500/15"
                    : "border-zinc-800 bg-zinc-900/60 hover:border-zinc-700"
                }`}
              >
                <div className="h-9 rounded-lg bg-zinc-950 border border-zinc-800/70 flex items-center justify-center px-1 overflow-hidden mb-1.5">
                  <span
                    className="text-xs truncate"
                    style={{
                      fontFamily: tpl.fontFamily,
                      fontWeight: tpl.bold ? 900 : 500,
                      color: tpl.highlightColor,
                      backgroundColor: tpl.bgBox ? tpl.bgColor : "transparent",
                      padding: tpl.bgBox ? "2px 6px" : "0",
                      borderRadius: tpl.bgBox ? "4px" : "0",
                    }}
                  >
                    {tpl.uppercase ? "VIRAL HOOK" : "Viral Hook"}
                  </span>
                </div>
                <p className="text-xs font-medium text-white truncate">{tpl.name}</p>
                <p className="text-[10px] text-zinc-500 truncate">{tpl.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Formatting Controls */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-300">Uppercase</span>
          <button
            onClick={() => onUpdateOverrides({ ...overrides, uppercase: !uppercase })}
            className={`w-10 h-5 rounded-full transition relative ${
              uppercase ? "bg-violet-600" : "bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                uppercase ? "left-5.5" : "left-0.5"
              }`}
            />
          </button>
        </div>
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-zinc-300">Words per line</span>
            <span className="font-mono text-violet-300">{wordsPerLine}</span>
          </div>
          <input
            type="range"
            min={1}
            max={6}
            value={wordsPerLine}
            onChange={(e) => onUpdateOverrides({ ...overrides, words_per_line: Number(e.target.value) })}
            className="w-full"
          />
        </div>
      </div>

      {/* Editable Caption Cues */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Caption cues ({clipCues.length})
          </h3>
          <div className="flex items-center gap-2">
            <button
              onClick={addCue}
              className="flex items-center gap-1 text-[11px] text-violet-300 hover:text-violet-200"
            >
              <Plus className="h-3 w-3" />
              Add cue
            </button>
            <button
              onClick={resetStyle}
              className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white transition"
              title="Reset per-clip formatting overrides"
            >
              <RotateCcw className="w-3 h-3" />
              Reset style
            </button>
          </div>
        </div>
        <p className="text-[11px] text-zinc-500">
          Edit cue text and source timing. Changes are shared by the timeline, preview, and export.
        </p>

        {clipCues.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            No caption cues in this clip range. Add a cue to enter missed dialogue.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
            {clipCues.map((cue, index) => {
              const isNow = currentTime >= cue.start && currentTime <= cue.end;

              return (
                <div
                  key={cue.id ?? `cue-${index}`}
                  className={`space-y-1.5 rounded-lg border p-2 transition ${
                    isNow
                      ? "border-violet-500/70 bg-violet-500/10"
                      : "border-zinc-800/80 bg-zinc-900/50"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() => onSeek(cue.start)}
                      className="font-mono text-[10px] text-zinc-400 hover:text-cyan-300"
                    >
                      {formatTime(cue.start, true)}
                    </button>
                    <input
                      aria-label="Caption cue start time"
                      type="number"
                      min={0}
                      max={cue.end - 0.05}
                      step={0.05}
                      value={cue.start}
                      onChange={(event) => {
                        const start = Number(event.target.value);
                        if (Number.isFinite(start) && start >= 0 && start < cue.end) {
                          onCuesChange(cues.map((item) => item.id === cue.id ? { ...item, start } : item));
                        }
                      }}
                      className="w-20 rounded border border-zinc-700 bg-zinc-950 px-1 py-1 text-[11px] text-zinc-300"
                    />
                    <input
                      aria-label="Caption cue end time"
                      type="number"
                      min={cue.start + 0.05}
                      max={duration}
                      step={0.05}
                      value={cue.end}
                      onChange={(event) => {
                        const end = Number(event.target.value);
                        if (Number.isFinite(end) && end > cue.start && end <= duration) {
                          onCuesChange(cues.map((item) => item.id === cue.id ? { ...item, end } : item));
                        }
                      }}
                      className="w-20 rounded border border-zinc-700 bg-zinc-950 px-1 py-1 text-[11px] text-zinc-300"
                    />
                    <div className="ml-0 sm:ml-auto flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => splitCue(cue)}
                        disabled={cue.text.trim().split(/\s+/).length < 2}
                        title="Split cue into two phrases"
                        className="rounded p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                      >
                        <Split className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => mergeCueWithNext(cue)}
                        disabled={index === clipCues.length - 1}
                        title="Merge with the next cue"
                        className="rounded px-1 text-[10px] text-zinc-400 hover:text-white disabled:opacity-30"
                      >
                        Merge
                      </button>
                      <button
                        onClick={() => onCuesChange(cues.filter((item) => item.id !== cue.id))}
                        title="Delete cue"
                        className="rounded p-1 text-zinc-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <input
                    value={
                      cue.id !== null
                        ? overrides.word_texts?.[String(cue.id)] ?? cue.text
                        : cue.text
                    }
                    maxLength={500}
                    onChange={(event) =>
                      onCuesChange(
                        cues.map((item) =>
                          item.id === cue.id ? { ...item, text: event.target.value } : item
                        )
                      )
                    }
                    className="w-full bg-transparent text-sm text-white focus:outline-none focus:bg-zinc-950 rounded px-1.5 py-1"
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
