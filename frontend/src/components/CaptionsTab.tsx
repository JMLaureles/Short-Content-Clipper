import { useMemo } from "react";
import { Eye, EyeOff, Plus, RotateCcw, Sparkles, Type } from "lucide-react";
import { api } from "../api";
import { CAPTION_TEMPLATES, getCaptionTemplate } from "../constants/captionTemplates";
import { formatTime } from "../constants/defaults";
import type { CaptionOverride, ClipModel, EditedWord, WordToken } from "../types";
import { getEditableWordsForClip } from "../utils/captionLayout";

interface Props {
  clip: ClipModel;
  words: WordToken[];
  currentTime: number;
  onPatch: (patch: Partial<ClipModel>) => void;
  onSeek: (time: number) => void;
}

export function CaptionsTab({ clip, words, currentTime, onPatch, onSeek }: Props) {
  const activeTemplate = getCaptionTemplate(clip.caption_template_id);
  const editableWords = useMemo(() => getEditableWordsForClip(clip, words), [clip, words]);
  const overrides = clip.caption_overrides;

  const uppercase =
    overrides.uppercase !== null && overrides.uppercase !== undefined
      ? overrides.uppercase
      : activeTemplate.uppercase;
  const wordsPerLine = overrides.words_per_line ?? activeTemplate.wordsPerLine;

  const updateWord = (id: string, patch: Partial<EditedWord>) => {
    const next = editableWords.map((w) => (w.id === id ? { ...w, ...patch } : w));
    onPatch({ edited_words: next });
  };

  const addWordAtPlayhead = () => {
    const start = Math.max(clip.start_time, Math.min(clip.end_time - 0.5, currentTime));
    const end = Math.min(clip.end_time, start + 0.8);
    const added: EditedWord = {
      id: `custom_${Date.now()}`,
      start: Number(start.toFixed(3)),
      end: Number(Math.max(start + 0.25, end).toFixed(3)),
      text: "missed",
      hidden: false,
      is_custom: true,
    };
    const next = [...editableWords, added].sort((a, b) => a.start - b.start);
    onPatch({ edited_words: next });
  };

  const handleCleanFillers = async () => {
    try {
      const res = await api.cleanFillers(clip.id);
      if (res.hide_word_ids.length === 0) return;
      const toHide = new Set(res.hide_word_ids);
      const next = editableWords.map((w) => (toHide.has(String(w.id)) ? { ...w, hidden: true } : w));
      onPatch({ edited_words: next });
    } catch {
      // ignore
    }
  };

  const resetEdits = () => {
    const cleanOverrides: CaptionOverride = {
      word_texts: {},
      hidden_word_ids: [],
      uppercase: null,
      words_per_line: null,
    };
    onPatch({
      edited_words: null,
      caption_overrides: cleanOverrides,
      caption_scale: 1.0,
      caption_y_pct: activeTemplate.defaultYPct,
    });
  };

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
                onClick={() =>
                  onPatch({
                    caption_template_id: tpl.id,
                    caption_y_pct: tpl.defaultYPct,
                  })
                }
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

      {/* Size, Position & Format Sliders */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 space-y-3">
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-zinc-300">Caption Size</span>
            <span className="font-mono text-violet-300">{(clip.caption_scale ?? 1).toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={0.6}
            max={1.6}
            step={0.05}
            value={clip.caption_scale ?? 1}
            onChange={(e) => onPatch({ caption_scale: parseFloat(e.target.value) })}
            className="w-full"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-zinc-300">Vertical Position</span>
            <span className="font-mono text-cyan-300">{Math.round(clip.caption_y_pct ?? 78)}%</span>
          </div>
          <input
            type="range"
            min={15}
            max={90}
            step={1}
            value={clip.caption_y_pct ?? 78}
            onChange={(e) => onPatch({ caption_y_pct: parseFloat(e.target.value) })}
            className="w-full"
          />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-300">Uppercase</span>
          <button
            onClick={() => onPatch({ caption_overrides: { ...overrides, uppercase: !uppercase } })}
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
            onChange={(e) =>
              onPatch({ caption_overrides: { ...overrides, words_per_line: Number(e.target.value) } })
            }
            className="w-full"
          />
        </div>
      </div>

      {/* Word-by-Word Editor */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Words ({editableWords.length})
          </h3>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void handleCleanFillers()}
              title="Auto-hide um/uh/stutters"
              className="flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/25"
            >
              <Sparkles className="w-2.5 h-2.5" />
              Fillers
            </button>
            <button
              onClick={addWordAtPlayhead}
              title="Add a missed word at current playhead"
              className="flex items-center gap-1 rounded-md bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25"
            >
              <Plus className="w-2.5 h-2.5" />
              Add
            </button>
            <button
              onClick={resetEdits}
              title="Reset captions back to original Whisper transcript"
              className="text-zinc-400 hover:text-white p-0.5"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </div>

        {editableWords.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            No caption words yet. Click <strong>Add</strong> to insert one at the playhead.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
            {editableWords.map((w) => {
              const isNow = currentTime >= w.start && currentTime <= w.end;
              return (
                <div
                  key={w.id}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 transition ${
                    isNow
                      ? "border-violet-500/70 bg-violet-500/10"
                      : w.hidden
                      ? "border-zinc-800/50 bg-zinc-900/20 opacity-45"
                      : "border-zinc-800/80 bg-zinc-900/50"
                  }`}
                >
                  <button
                    onClick={() => onSeek(w.start)}
                    className="font-mono text-[10px] text-zinc-400 hover:text-cyan-300 shrink-0 w-11 text-left"
                    title="Jump preview to this word"
                  >
                    {formatTime(w.start, true)}
                  </button>
                  <input
                    value={w.text}
                    onChange={(e) => updateWord(w.id, { text: e.target.value })}
                    disabled={!!w.hidden}
                    className="flex-1 min-w-0 bg-transparent text-xs text-white focus:outline-none focus:bg-zinc-950 rounded px-1.5 py-0.5"
                  />
                  {w.is_custom && (
                    <span className="text-[9px] rounded bg-amber-500/20 text-amber-300 px-1">
                      +
                    </span>
                  )}
                  <button
                    onClick={() => updateWord(w.id, { hidden: !w.hidden })}
                    title={w.hidden ? "Restore word" : "Hide word"}
                    className="text-zinc-500 hover:text-white p-0.5 shrink-0"
                  >
                    {w.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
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
