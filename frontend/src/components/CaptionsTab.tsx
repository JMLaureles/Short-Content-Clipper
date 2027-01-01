import { useMemo } from "react";
import { Eye, EyeOff, RotateCcw, Type } from "lucide-react";
import { CAPTION_TEMPLATES, getCaptionTemplate } from "../constants/captionTemplates";
import { formatTime } from "../constants/defaults";
import type { CaptionOverride, ClipModel, WordToken } from "../types";

interface Props {
  clip: ClipModel;
  words: WordToken[];
  currentTime: number;
  onSelectTemplate: (templateId: string) => void;
  onUpdateOverrides: (overrides: CaptionOverride) => void;
  onSeek: (time: number) => void;
}

export function CaptionsTab({
  clip,
  words,
  currentTime,
  onSelectTemplate,
  onUpdateOverrides,
  onSeek,
}: Props) {
  const activeTemplate = getCaptionTemplate(clip.caption_template_id);
  const clipWords = useMemo(
    () =>
      words.filter((w) => {
        const mid = (w.start + w.end) / 2;
        return mid >= clip.start_time && mid <= clip.end_time;
      }),
    [words, clip.start_time, clip.end_time]
  );

  const overrides = clip.caption_overrides;
  const hiddenSet = useMemo(() => new Set(overrides.hidden_word_ids ?? []), [overrides.hidden_word_ids]);

  const updateWordText = (wordId: number, newText: string) => {
    const nextTexts = { ...(overrides.word_texts ?? {}) };
    nextTexts[String(wordId)] = newText;
    onUpdateOverrides({ ...overrides, word_texts: nextTexts });
  };

  const toggleWordHidden = (wordId: number) => {
    const nextHidden = new Set(overrides.hidden_word_ids ?? []);
    if (nextHidden.has(wordId)) nextHidden.delete(wordId);
    else nextHidden.add(wordId);
    onUpdateOverrides({ ...overrides, hidden_word_ids: Array.from(nextHidden) });
  };

  const resetEdits = () => {
    onUpdateOverrides({ word_texts: {}, hidden_word_ids: [], uppercase: null, words_per_line: null });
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

      {/* Word-by-Word Editor */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Rewrite Captions ({clipWords.length})
          </h3>
          <button
            onClick={resetEdits}
            className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white transition"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
        <p className="text-[11px] text-zinc-500">
          Fix any misheard word below. Click a timestamp to jump the preview.
        </p>

        {clipWords.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            No spoken words detected in this clip range.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
            {clipWords.map((w) => {
              const hidden = hiddenSet.has(w.id);
              const val = overrides.word_texts?.[String(w.id)] ?? w.text;
              const isNow = currentTime >= w.start && currentTime <= w.end;

              return (
                <div
                  key={w.id}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 transition ${
                    isNow
                      ? "border-violet-500/70 bg-violet-500/10"
                      : hidden
                      ? "border-zinc-800/50 bg-zinc-900/20 opacity-50"
                      : "border-zinc-800/80 bg-zinc-900/50"
                  }`}
                >
                  <button
                    onClick={() => onSeek(w.start)}
                    className="font-mono text-[10px] text-zinc-400 hover:text-cyan-300 shrink-0 w-12 text-left"
                  >
                    {formatTime(w.start, true)}
                  </button>
                  <input
                    value={val}
                    onChange={(e) => updateWordText(w.id, e.target.value)}
                    disabled={hidden}
                    className="flex-1 min-w-0 bg-transparent text-sm text-white focus:outline-none focus:bg-zinc-950 rounded px-1.5 py-0.5"
                  />
                  <button
                    onClick={() => toggleWordHidden(w.id)}
                    title={hidden ? "Restore word" : "Hide word from captions"}
                    className="text-zinc-500 hover:text-white p-0.5 shrink-0"
                  >
                    {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
