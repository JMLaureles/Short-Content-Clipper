import { useState } from "react";
import { Check, Copy, Loader2, Scissors, Share2, Sparkles, Wand2, X } from "lucide-react";
import { api } from "../api";
import { formatTime } from "../constants/defaults";
import type { AIEditProposal, AIProvider, ClipModel, WordToken } from "../types";
import { getEditableWordsForClip } from "../utils/captionLayout";

interface Props {
  clip: ClipModel;
  words: WordToken[];
  provider: AIProvider;
  model: string;
  onApplyPatch: (patch: Partial<ClipModel>) => void;
}

const QUICK_ACTIONS = [
  {
    label: "Rewrite Hook",
    icon: Sparkles,
    prompt: "Write a much stronger, curiosity-driven opening hook_text (under 7 words) that makes viewers stop scrolling.",
  },
  {
    label: "Tighten Clip",
    icon: Scissors,
    prompt: "Tighten the start_time and/or end_time to remove any slow lead-in or trailing filler so the clip is punchier and ends cleanly.",
  },
  {
    label: "Polish Captions",
    icon: Wand2,
    prompt: "Fix any obvious Whisper typos, capitalization, or missing punctuation in the caption words using word_updates.",
  },
];

export function AIEditorTab({ clip, words, provider, model, onApplyPatch }: Props) {
  const [instruction, setInstruction] = useState("");
  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AIEditProposal | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const runAIEdit = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    setProposal(null);
    try {
      const res = await api.aiEditClip(clip.id, clean, provider, model);
      setProposal(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI edit failed.");
    } finally {
      setLoading(false);
    }
  };

  const applyProposal = () => {
    if (!proposal) return;
    const patch: Partial<ClipModel> = {};
    if (proposal.new_title) patch.title = proposal.new_title;
    if (proposal.new_hook_text !== null && proposal.new_hook_text !== undefined) {
      patch.hook_text = proposal.new_hook_text;
      patch.hook_enabled = proposal.hook_enabled ?? true;
    } else if (proposal.hook_enabled !== null && proposal.hook_enabled !== undefined) {
      patch.hook_enabled = proposal.hook_enabled;
    }
    if (proposal.new_start_time !== null && proposal.new_start_time !== undefined) {
      patch.start_time = proposal.new_start_time;
    }
    if (proposal.new_end_time !== null && proposal.new_end_time !== undefined) {
      patch.end_time = proposal.new_end_time;
    }
    if (proposal.new_segments) {
      patch.segments = proposal.new_segments;
    }
    if (proposal.caption_template_id) patch.caption_template_id = proposal.caption_template_id;
    if (proposal.caption_scale !== null && proposal.caption_scale !== undefined) {
      patch.caption_scale = proposal.caption_scale;
    }
    if (proposal.caption_y_pct !== null && proposal.caption_y_pct !== undefined) {
      patch.caption_y_pct = proposal.caption_y_pct;
    }

    const hasWordChanges =
      Object.keys(proposal.word_updates || {}).length > 0 ||
      (proposal.hide_word_ids || []).length > 0;
    if (hasWordChanges) {
      const hideSet = new Set(proposal.hide_word_ids || []);
      const editable = getEditableWordsForClip(clip, words).map((w) => {
        const updatedText = proposal.word_updates?.[w.id];
        return {
          ...w,
          text: updatedText !== undefined ? updatedText : w.text,
          hidden: hideSet.has(w.id) ? true : w.hidden,
        };
      });
      patch.edited_words = editable;
    }

    onApplyPatch(patch);
    setProposal(null);
    setInstruction("");
  };

  const handleCleanFillers = async () => {
    setError(null);
    try {
      const res = await api.cleanFillers(clip.id);
      if (res.count === 0) {
        setProposal({
          summary: "No filler words (um, uh, stutters) detected in this clip!",
          word_updates: {},
          hide_word_ids: [],
        });
        return;
      }
      setProposal({
        summary: `Hide ${res.count} detected filler word(s)/stutter(s) from captions.`,
        word_updates: {},
        hide_word_ids: res.hide_word_ids,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Filler cleanup failed.");
    }
  };

  const handleSocialMeta = async () => {
    setSocialLoading(true);
    setError(null);
    try {
      const meta = await api.generateSocialMeta(clip.id);
      onApplyPatch({ social_meta: meta });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate social metadata.");
    } finally {
      setSocialLoading(false);
    }
  };

  const copyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedField(key);
    setTimeout(() => setCopiedField((k) => (k === key ? null : k)), 1400);
  };

  const wordUpdateCount = Object.keys(proposal?.word_updates ?? {}).length;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wand2 className="w-3.5 h-3.5 text-violet-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              AI Co-Editor
            </h3>
          </div>
          <span className="text-[10px] font-mono text-zinc-500">{provider} · {model}</span>
        </div>
        <p className="text-[11px] text-zinc-500 leading-relaxed">
          Tell the AI how to improve this clip. Changes appear as a preview card before applying — and everything supports <kbd className="px-1 rounded bg-zinc-800 text-zinc-300">Ctrl+Z</kbd>.
        </p>
      </div>

      {/* Quick Action Chips */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_ACTIONS.map((qa) => (
          <button
            key={qa.label}
            disabled={loading}
            onClick={() => void runAIEdit(qa.prompt)}
            className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-violet-500/50 hover:bg-violet-500/10 px-2.5 py-1.5 text-[11px] text-zinc-200 transition disabled:opacity-40"
          >
            <qa.icon className="w-3 h-3 text-violet-400" />
            {qa.label}
          </button>
        ))}
        <button
          disabled={loading}
          onClick={() => void handleCleanFillers()}
          className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1.5 text-[11px] text-emerald-200 transition disabled:opacity-40"
        >
          <Sparkles className="w-3 h-3" />
          Remove Fillers
        </button>
      </div>

      {/* Free-form Instruction */}
      <div className="space-y-2">
        <textarea
          rows={3}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder='e.g. "Make the hook punchier, switch to Neon Punch, and raise captions slightly"'
          className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none resize-none"
        />
        <button
          disabled={loading || !instruction.trim()}
          onClick={() => void runAIEdit(instruction)}
          className="w-full rounded-xl bg-violet-600 hover:bg-violet-500 py-2 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition disabled:opacity-40"
        >
          {loading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Thinking...
            </>
          ) : (
            <>
              <Wand2 className="w-3.5 h-3.5" />
              Propose AI Edit
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Diff Proposal Card */}
      {proposal && (
        <div className="rounded-2xl border border-violet-500/40 bg-violet-500/10 p-3.5 space-y-2.5">
          <p className="text-xs font-medium text-white leading-relaxed">{proposal.summary}</p>
          <div className="space-y-1 text-[11px] font-mono text-zinc-300">
            {proposal.new_title && <div>• Title → “{proposal.new_title}”</div>}
            {proposal.new_hook_text !== null && proposal.new_hook_text !== undefined && (
              <div>• Hook → “{proposal.new_hook_text}”</div>
            )}
            {(proposal.new_start_time != null || proposal.new_end_time != null) && (
              <div>
                • Trim → {formatTime(proposal.new_start_time ?? clip.start_time, true)} –{" "}
                {formatTime(proposal.new_end_time ?? clip.end_time, true)}
              </div>
            )}
            {proposal.caption_template_id && <div>• Template → {proposal.caption_template_id}</div>}
            {proposal.caption_scale != null && <div>• Size → {proposal.caption_scale}×</div>}
            {proposal.caption_y_pct != null && <div>• Position Y → {proposal.caption_y_pct}%</div>}
            {wordUpdateCount > 0 && <div>• Rewrite {wordUpdateCount} caption word(s)</div>}
            {proposal.hide_word_ids.length > 0 && (
              <div>• Hide {proposal.hide_word_ids.length} word(s)</div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              onClick={() => setProposal(null)}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              <X className="w-3 h-3" />
              Discard
            </button>
            <button
              onClick={applyProposal}
              className="flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1 text-xs font-semibold text-white"
            >
              <Check className="w-3 h-3" />
              Apply Changes
            </button>
          </div>
        </div>
      )}

      {/* Social Pack Generator */}
      <div className="pt-3 border-t border-zinc-800/80 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-3.5 h-3.5 text-cyan-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Social Pack
            </h3>
          </div>
          <button
            disabled={socialLoading}
            onClick={() => void handleSocialMeta()}
            className="flex items-center gap-1 rounded-md bg-cyan-500/15 border border-cyan-500/30 hover:bg-cyan-500/25 px-2 py-0.5 text-[10px] text-cyan-200 disabled:opacity-40"
          >
            {socialLoading ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Sparkles className="w-2.5 h-2.5" />}
            Generate
          </button>
        </div>

        {clip.social_meta && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[10px] uppercase text-zinc-500">Title</span>
                <p className="text-white font-medium">{clip.social_meta.title}</p>
              </div>
              <button
                onClick={() => copyText("title", clip.social_meta!.title)}
                className="text-zinc-400 hover:text-white p-1 shrink-0"
              >
                {copiedField === "title" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[10px] uppercase text-zinc-500">Description</span>
                <p className="text-zinc-300 leading-relaxed">{clip.social_meta.description}</p>
              </div>
              <button
                onClick={() => copyText("desc", clip.social_meta!.description)}
                className="text-zinc-400 hover:text-white p-1 shrink-0"
              >
                {copiedField === "desc" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[10px] uppercase text-zinc-500">Hashtags</span>
                <p className="text-cyan-300">{clip.social_meta.hashtags.join(" ")}</p>
              </div>
              <button
                onClick={() => copyText("tags", clip.social_meta!.hashtags.join(" "))}
                className="text-zinc-400 hover:text-white p-1 shrink-0"
              >
                {copiedField === "tags" ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
