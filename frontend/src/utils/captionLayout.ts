import { getCaptionTemplate } from "../constants/captionTemplates";
import type { ClipModel, EditedWord, WordToken } from "../types";

export interface DisplayWord {
  id: string;
  start: number;
  end: number;
  text: string;
  hidden?: boolean;
  is_custom?: boolean;
}

/** Materialize editable words for a clip, preferring clip.edited_words when initialized. */
export function getEditableWordsForClip(clip: ClipModel, transcriptWords: WordToken[]): EditedWord[] {
  if (clip.edited_words !== null && clip.edited_words !== undefined) {
    return [...clip.edited_words].sort((a, b) => a.start - b.start || a.end - b.end);
  }
  const hidden = new Set(clip.caption_overrides.hidden_word_ids ?? []);
  const overrides = clip.caption_overrides.word_texts ?? {};
  return transcriptWords
    .filter((w) => {
      const mid = (w.start + w.end) / 2;
      return mid >= clip.start_time && mid <= clip.end_time;
    })
    .map((w) => ({
      id: String(w.id),
      start: Number(w.start.toFixed(3)),
      end: Number(Math.max(w.end, w.start + 0.05).toFixed(3)),
      text: (overrides[String(w.id)] ?? w.text).trim(),
      hidden: hidden.has(w.id),
      is_custom: false,
    }))
    .filter((w) => w.text.length > 0);
}

/** Return visible active words sorted chronologically inside the clip range. */
export function getVisibleClipWords(clip: ClipModel, transcriptWords: WordToken[]): DisplayWord[] {
  return getEditableWordsForClip(clip, transcriptWords)
    .filter((w) => !w.hidden && w.text.trim().length > 0)
    .filter((w) => {
      const mid = (w.start + w.end) / 2;
      return mid >= clip.start_time - 0.1 && mid <= clip.end_time + 0.1;
    })
    .map((w) => ({
      id: String(w.id),
      start: w.start,
      end: w.end,
      text: w.text.trim(),
      hidden: false,
      is_custom: w.is_custom,
    }));
}

/** Mirror of backend captions.py group_words_into_lines() for 1:1 parity. */
export function groupWordsIntoLines(
  words: DisplayWord[],
  wordsPerLine: number,
  maxGap = 0.65
): DisplayWord[][] {
  if (words.length === 0) return [];
  const groups: DisplayWord[][] = [];
  let current: DisplayWord[] = [];
  for (const w of words) {
    let shouldBreak = false;
    if (current.length > 0) {
      const prev = current[current.length - 1];
      if (current.length >= wordsPerLine) shouldBreak = true;
      else if (w.start - prev.end > maxGap) shouldBreak = true;
      else if (/[.!?]$/.test(prev.text) && current.length >= Math.max(1, wordsPerLine - 1)) {
        shouldBreak = true;
      }
    }
    if (shouldBreak) {
      groups.push(current);
      current = [w];
    } else {
      current.push(w);
    }
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/** Mirror of backend compute_max_chars_per_line() for 1:1 parity. */
export function computeMaxCharsPerLine(
  outW: number,
  effectiveFontSizePx: number,
  uppercase: boolean
): number {
  const usableWidth = outW * 0.86;
  const avgCharFactor = uppercase ? 0.64 : 0.52;
  return Math.max(6, Math.floor(usableWidth / Math.max(1, effectiveFontSizePx * avgCharFactor)));
}

/** Mirror of backend layout_group_lines() so preview & exported MP4 wrap identically. */
export function layoutGroupLines(
  group: DisplayWord[],
  uppercase: boolean,
  maxCharsPerLine: number
): Array<Array<{ idx: number; word: DisplayWord; display: string }>> {
  const rendered: Array<Array<{ idx: number; word: DisplayWord; display: string }>> = [];
  let curLine: Array<{ idx: number; word: DisplayWord; display: string }> = [];
  let curLen = 0;

  group.forEach((word, idx) => {
    const display = uppercase ? word.text.toUpperCase() : word.text;
    const needed = display.length + (curLine.length > 0 ? 1 : 0);
    if (curLine.length > 0 && curLen + needed > maxCharsPerLine) {
      rendered.push(curLine);
      curLine = [{ idx, word, display }];
      curLen = display.length;
    } else {
      curLine.push({ idx, word, display });
      curLen += needed;
    }
  });
  if (curLine.length > 0) rendered.push(curLine);
  return rendered;
}

/** Compute exact WYSIWYG metrics matching backend generate_ass_subtitles(). */
export function computePreviewCaptionMetrics(clip: ClipModel, previewWidth: number, previewHeight: number) {
  const tpl = getCaptionTemplate(clip.caption_template_id);
  const outW = Math.max(320, clip.output_width || 1080);
  const outH = Math.max(320, clip.output_height || 1920);
  const baseScale = (Math.min(outW, outH) / 1080) * (clip.caption_scale || 1.0);
  const assFontSize = Math.max(18, Math.round(tpl.assFontSize * baseScale));
  const outlineW = Math.max(1, tpl.outlineWidth * baseScale);
  const renderRatio = previewHeight > 0 ? previewHeight / outH : previewWidth / outW;

  return {
    template: tpl,
    outW,
    outH,
    assFontSize,
    cssFontSizePx: Math.max(8, assFontSize * renderRatio * tpl.cssMetricRatio),
    cssOutlinePx: Math.max(0.7, outlineW * renderRatio * 0.72),
    hookCssFontSizePx: Math.max(9, 58 * (Math.min(outW, outH) / 1080) * renderRatio * 0.78),
    yPct: Math.max(10, Math.min(92, clip.caption_y_pct ?? tpl.defaultYPct)),
  };
}
