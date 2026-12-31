import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  GripHorizontal,
  Layers,
  Plus,
  Scissors,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getCaptionTemplate } from "../constants/captionTemplates";
import { LAYER_COLORS, formatTime } from "../constants/defaults";
import type { ClipModel, EditedWord, WordToken } from "../types";
import { getEditableWordsForClip, groupWordsIntoLines } from "../utils/captionLayout";

interface Props {
  clips: ClipModel[];
  activeClip: ClipModel | null;
  words: WordToken[];
  duration: number;
  currentTime: number;
  onSelectClip: (clipId: string) => void;
  onSeek: (time: number) => void;
  onWorkAreaChange: (clipId: string, start: number, end: number, commit: boolean) => void;
  onEditedWordsChange: (clipId: string, editedWords: EditedWord[], commit: boolean) => void;
  onSplitAtPlayhead: () => void;
}

const HEIGHT_STORAGE_KEY = "content_clipper_timeline_height";
const MIN_HEIGHT = 175;
const DEFAULT_HEIGHT = 270;

function clampHeight(value: number): number {
  const maxAllowed = Math.max(MIN_HEIGHT + 80, Math.min(580, Math.floor(window.innerHeight * 0.62)));
  return Math.max(MIN_HEIGHT, Math.min(maxAllowed, Math.round(value)));
}

function chooseTickStep(visibleDuration: number): number {
  if (visibleDuration <= 8) return 0.5;
  if (visibleDuration <= 20) return 1;
  if (visibleDuration <= 45) return 2;
  if (visibleDuration <= 120) return 5;
  if (visibleDuration <= 300) return 15;
  if (visibleDuration <= 600) return 30;
  return 60;
}

interface CaptionBlock {
  key: string;
  wordIds: string[];
  start: number;
  end: number;
  text: string;
}

export function TimelineWorkArea({
  clips,
  activeClip,
  words,
  duration,
  currentTime,
  onSelectClip,
  onSeek,
  onWorkAreaChange,
  onEditedWordsChange,
  onSplitAtPlayhead,
}: Props) {
  const scrollWrapRef = useRef<HTMLDivElement>(null);
  const trackAreaRef = useRef<HTMLDivElement>(null);

  const [panelHeight, setPanelHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(HEIGHT_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_HEIGHT) return clampHeight(saved);
    } catch {
      // ignore
    }
    return DEFAULT_HEIGHT;
  });
  const [isResizing, setIsResizing] = useState(false);
  const [timeZoom, setTimeZoom] = useState(1);
  const [editingBlock, setEditingBlock] = useState<CaptionBlock | null>(null);
  const [editingText, setEditingText] = useState("");

  useEffect(() => {
    const onWinResize = () => setPanelHeight((h) => clampHeight(h));
    window.addEventListener("resize", onWinResize);
    return () => window.removeEventListener("resize", onWinResize);
  }, []);

  const safeDuration = Math.max(duration, activeClip?.end_time ?? 10, 1);
  const innerWidthPct = Math.max(100, timeZoom * 100);
  const visibleDuration = safeDuration / Math.max(1, timeZoom);
  const tickStep = chooseTickStep(visibleDuration);

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= safeDuration + 0.001; t += tickStep) {
      arr.push(Number(t.toFixed(2)));
    }
    return arr;
  }, [safeDuration, tickStep]);

  const timeToPct = (t: number) => Math.max(0, Math.min(100, (t / safeDuration) * 100));

  const clientXToTime = (clientX: number): number => {
    const rect = trackAreaRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * safeDuration;
  };

  // Build editable caption blocks for the active clip
  const allEditableWords = useMemo(
    () => (activeClip ? getEditableWordsForClip(activeClip, words) : []),
    [activeClip, words]
  );

  const captionBlocks = useMemo<CaptionBlock[]>(() => {
    if (!activeClip) return [];
    const tpl = getCaptionTemplate(activeClip.caption_template_id);
    const wordsPerLine = activeClip.caption_overrides.words_per_line ?? tpl.wordsPerLine;
    const visible = allEditableWords
      .filter((w) => !w.hidden && w.text.trim())
      .map((w) => ({ id: w.id, start: w.start, end: w.end, text: w.text.trim() }));
    const groups = groupWordsIntoLines(visible, wordsPerLine);
    return groups.map((g, idx) => ({
      key: `${g[0].id}_${idx}`,
      wordIds: g.map((w) => w.id),
      start: g[0].start,
      end: g[g.length - 1].end,
      text: g.map((w) => w.text).join(" "),
    }));
  }, [activeClip, allEditableWords]);

  const startResizeDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = panelHeight;
    let latestHeight = startHeight;
    setIsResizing(true);

    const onMove = (ev: PointerEvent) => {
      latestHeight = clampHeight(startHeight + (startY - ev.clientY));
      setPanelHeight(latestHeight);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setIsResizing(false);
      try {
        localStorage.setItem(HEIGHT_STORAGE_KEY, String(latestHeight));
      } catch {
        // ignore
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startHandleDrag = (
    e: React.PointerEvent,
    clip: ClipModel,
    edge: "start" | "end" | "move"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    const origX = e.clientX;
    const origStart = clip.start_time;
    const origEnd = clip.end_time;
    const width = trackAreaRef.current?.getBoundingClientRect().width || 1;
    let latestStart = origStart;
    let latestEnd = origEnd;

    const onMove = (ev: PointerEvent) => {
      if (edge === "move") {
        const dt = ((ev.clientX - origX) / width) * safeDuration;
        const len = origEnd - origStart;
        latestStart = Math.max(0, Math.min(safeDuration - len, origStart + dt));
        latestEnd = latestStart + len;
      } else if (edge === "start") {
        latestStart = Math.max(0, Math.min(origEnd - 0.5, clientXToTime(ev.clientX)));
      } else {
        latestEnd = Math.min(safeDuration, Math.max(origStart + 0.5, clientXToTime(ev.clientX)));
      }
      onWorkAreaChange(clip.id, Number(latestStart.toFixed(2)), Number(latestEnd.toFixed(2)), false);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onWorkAreaChange(clip.id, Number(latestStart.toFixed(2)), Number(latestEnd.toFixed(2)), true);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startCaptionDrag = (
    e: React.PointerEvent,
    block: CaptionBlock,
    edge: "start" | "end" | "move"
  ) => {
    if (!activeClip) return;
    e.stopPropagation();
    e.preventDefault();
    const origX = e.clientX;
    const origStart = block.start;
    const origEnd = block.end;
    const origDur = Math.max(0.15, origEnd - origStart);
    const width = trackAreaRef.current?.getBoundingClientRect().width || 1;
    const idSet = new Set(block.wordIds);
    const snapshot = allEditableWords.map((w) => ({ ...w }));
    let latestList = snapshot;

    const onMove = (ev: PointerEvent) => {
      let nextStart = origStart;
      let nextEnd = origEnd;
      if (edge === "move") {
        const dt = ((ev.clientX - origX) / width) * safeDuration;
        nextStart = Math.max(0, Math.min(safeDuration - origDur, origStart + dt));
        nextEnd = nextStart + origDur;
      } else if (edge === "start") {
        nextStart = Math.max(0, Math.min(origEnd - 0.15, clientXToTime(ev.clientX)));
      } else {
        nextEnd = Math.min(safeDuration, Math.max(origStart + 0.15, clientXToTime(ev.clientX)));
      }

      const nextDur = Math.max(0.15, nextEnd - nextStart);
      latestList = snapshot.map((w) => {
        if (!idSet.has(w.id)) return w;
        if (edge === "move") {
          const shift = nextStart - origStart;
          return {
            ...w,
            start: Number(Math.max(0, w.start + shift).toFixed(3)),
            end: Number(Math.max(0.05, w.end + shift).toFixed(3)),
          };
        }
        // Proportional stretch/compress of word timings inside resized block
        const relS = (w.start - origStart) / origDur;
        const relE = (w.end - origStart) / origDur;
        const s = nextStart + relS * nextDur;
        const en = Math.max(s + 0.05, nextStart + relE * nextDur);
        return { ...w, start: Number(s.toFixed(3)), end: Number(en.toFixed(3)) };
      });
      onEditedWordsChange(activeClip.id, latestList, false);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      onEditedWordsChange(activeClip.id, latestList, true);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleSaveBlockEdit = () => {
    if (!activeClip || !editingBlock) return;
    const tokens = editingText.trim().split(/\s+/).filter(Boolean);
    const idSet = new Set(editingBlock.wordIds);
    const remaining = allEditableWords.filter((w) => !idSet.has(w.id));

    if (tokens.length > 0) {
      const dur = Math.max(0.3, editingBlock.end - editingBlock.start);
      const step = dur / tokens.length;
      const newWords: EditedWord[] = tokens.map((tok, i) => ({
        id: i < editingBlock.wordIds.length ? editingBlock.wordIds[i] : `custom_${Date.now()}_${i}`,
        start: Number((editingBlock.start + i * step).toFixed(3)),
        end: Number((editingBlock.start + (i + 1) * step).toFixed(3)),
        text: tok,
        hidden: false,
        is_custom: i >= editingBlock.wordIds.length,
      }));
      const merged = [...remaining, ...newWords].sort((a, b) => a.start - b.start);
      onEditedWordsChange(activeClip.id, merged, true);
    } else {
      onEditedWordsChange(activeClip.id, remaining, true);
    }
    setEditingBlock(null);
  };

  const handleDeleteBlock = () => {
    if (!activeClip || !editingBlock) return;
    const idSet = new Set(editingBlock.wordIds);
    const remaining = allEditableWords.filter((w) => !idSet.has(w.id));
    onEditedWordsChange(activeClip.id, remaining, true);
    setEditingBlock(null);
  };

  const handleAddCaptionAtPlayhead = () => {
    if (!activeClip) return;
    const start = Math.max(
      activeClip.start_time,
      Math.min(Math.max(activeClip.start_time, activeClip.end_time - 1.2), currentTime)
    );
    const end = Math.min(activeClip.end_time, start + 1.5);
    const newId = `custom_${Date.now()}`;
    const newWord: EditedWord = {
      id: newId,
      start: Number(start.toFixed(3)),
      end: Number(Math.max(start + 0.4, end).toFixed(3)),
      text: "New caption",
      hidden: false,
      is_custom: true,
    };
    const nextList = [...allEditableWords, newWord].sort((a, b) => a.start - b.start);
    onEditedWordsChange(activeClip.id, nextList, true);
    setEditingBlock({
      key: newId,
      wordIds: [newId],
      start: newWord.start,
      end: newWord.end,
      text: newWord.text,
    });
    setEditingText(newWord.text);
  };

  const handleTimelineWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      setTimeZoom((z) => Math.max(1, Math.min(20, Number((z * factor).toFixed(2)))));
    }
  };

  const focusActiveClip = () => {
    if (!activeClip || !scrollWrapRef.current) return;
    const clipDur = Math.max(2, activeClip.end_time - activeClip.start_time);
    const targetZoom = Math.max(1, Math.min(20, safeDuration / (clipDur * 1.45)));
    setTimeZoom(Number(targetZoom.toFixed(2)));
    requestAnimationFrame(() => {
      const wrap = scrollWrapRef.current;
      if (!wrap) return;
      const totalWidth = wrap.scrollWidth;
      const centerRatio = (activeClip.start_time + clipDur / 2) / safeDuration;
      wrap.scrollLeft = Math.max(0, centerRatio * totalWidth - wrap.clientWidth / 2);
    });
  };

  const handleRulerClick = (e: React.MouseEvent) => {
    onSeek(clientXToTime(e.clientX));
  };

  const nudge = (edge: "start" | "end", delta: number) => {
    if (!activeClip) return;
    if (edge === "start") {
      const next = Math.max(0, Math.min(activeClip.end_time - 0.5, activeClip.start_time + delta));
      onWorkAreaChange(activeClip.id, Number(next.toFixed(2)), activeClip.end_time, true);
      onSeek(next);
    } else {
      const next = Math.min(safeDuration, Math.max(activeClip.start_time + 0.5, activeClip.end_time + delta));
      onWorkAreaChange(activeClip.id, activeClip.start_time, Number(next.toFixed(2)), true);
    }
  };

  const canSplit =
    !!activeClip &&
    currentTime > activeClip.start_time + 0.5 &&
    currentTime < activeClip.end_time - 0.5;

  return (
    <div
      className="shrink-0 border-t border-zinc-800 bg-zinc-950 flex flex-col min-h-0"
      style={{ height: `${panelHeight}px` }}
    >
      {/* Vertical Resize Handle */}
      <div
        onPointerDown={startResizeDrag}
        onDoubleClick={() => {
          setPanelHeight(DEFAULT_HEIGHT);
          try {
            localStorage.setItem(HEIGHT_STORAGE_KEY, String(DEFAULT_HEIGHT));
          } catch {
            // ignore
          }
        }}
        title="Drag up/down to resize work area (double-click to reset)"
        className={`h-2 shrink-0 flex items-center justify-center cursor-ns-resize transition select-none ${
          isResizing ? "bg-violet-500/40" : "bg-zinc-900/80 hover:bg-violet-500/25"
        }`}
      >
        <GripHorizontal className={`w-4 h-3 ${isResizing ? "text-violet-200" : "text-zinc-600"}`} />
      </div>

      {/* Work Area Controls */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 border-b border-zinc-800/80 bg-zinc-900/40">
        <div className="flex items-center gap-2 text-xs text-zinc-300 min-w-0">
          <Layers className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="font-medium shrink-0">Work Area</span>
          {activeClip && (
            <button
              onClick={onSplitAtPlayhead}
              disabled={!canSplit}
              title="Split active clip at playhead (Shortcut: S)"
              className="flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 px-2 py-0.5 text-[11px] text-zinc-200 disabled:opacity-35 transition"
            >
              <Scissors className="w-3 h-3 text-cyan-300" />
              Split (S)
            </button>
          )}
          {activeClip && (
            <button
              onClick={handleAddCaptionAtPlayhead}
              title="Insert missed caption word/phrase at playhead"
              className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-0.5 text-[11px] text-amber-200 transition"
            >
              <Plus className="w-3 h-3" />
              Add Caption
            </button>
          )}
        </div>

        {activeClip && (
          <div className="flex items-center gap-3 text-xs font-mono">
            <div className="flex items-center gap-1">
              <span className="text-zinc-500">IN</span>
              <button
                onClick={() => nudge("start", -0.5)}
                className="rounded bg-zinc-800 hover:bg-zinc-700 p-0.5 text-zinc-300"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <input
                type="number"
                step={0.1}
                min={0}
                max={Math.max(0, activeClip.end_time - 0.5)}
                value={Number(activeClip.start_time.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!Number.isNaN(val) && val >= 0 && val < activeClip.end_time - 0.2) {
                    onWorkAreaChange(activeClip.id, val, activeClip.end_time, true);
                  }
                }}
                className="w-16 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-center text-white focus:border-violet-500 focus:outline-none"
              />
              <button
                onClick={() => nudge("start", 0.5)}
                className="rounded bg-zinc-800 hover:bg-zinc-700 p-0.5 text-zinc-300"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <span className="text-zinc-500">OUT</span>
              <button
                onClick={() => nudge("end", -0.5)}
                className="rounded bg-zinc-800 hover:bg-zinc-700 p-0.5 text-zinc-300"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <input
                type="number"
                step={0.1}
                min={activeClip.start_time + 0.5}
                max={safeDuration}
                value={Number(activeClip.end_time.toFixed(2))}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!Number.isNaN(val) && val > activeClip.start_time + 0.2 && val <= safeDuration) {
                    onWorkAreaChange(activeClip.id, activeClip.start_time, val, true);
                  }
                }}
                className="w-16 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-center text-white focus:border-violet-500 focus:outline-none"
              />
              <button
                onClick={() => nudge("end", 0.5)}
                className="rounded bg-zinc-800 hover:bg-zinc-700 p-0.5 text-zinc-300"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <span className="rounded bg-violet-500/15 border border-violet-500/30 px-2 py-0.5 text-violet-300">
              {(activeClip.end_time - activeClip.start_time).toFixed(1)}s
            </span>
          </div>
        )}
      </div>

      {/* Main Scrollable Timeline (Vertical + Horizontal Zoom) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Sticky Left Track Labels */}
        <div className="w-28 shrink-0 border-r border-zinc-800/80 bg-zinc-950 flex flex-col overflow-hidden">
          <div className="h-6 shrink-0 border-b border-zinc-800/70 px-2.5 flex items-center text-[10px] uppercase tracking-wider text-zinc-500">
            Timeline
          </div>
          <div className="flex-1 min-h-0 overflow-hidden">
            {/* Captions Track Label */}
            <div className="h-10 px-2.5 flex items-center gap-1.5 border-b border-zinc-800/80 bg-amber-500/5 text-amber-300">
              <Type className="w-3 h-3 shrink-0" />
              <span className="text-[11px] font-semibold truncate">Captions</span>
            </div>
            {clips.map((clip, idx) => {
              const color = LAYER_COLORS[idx % LAYER_COLORS.length];
              const isActive = clip.id === activeClip?.id;
              return (
                <button
                  key={clip.id}
                  onClick={() => onSelectClip(clip.id)}
                  className={`w-full h-8 px-2.5 flex items-center gap-2 text-left border-b border-zinc-900 transition ${
                    isActive ? "bg-violet-500/15 text-white" : "text-zinc-400 hover:bg-zinc-900/70"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                  <span className="text-[11px] font-medium truncate">Layer {idx + 1}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Zoomable Horizontal + Vertical Scroll Track Area */}
        <div
          ref={scrollWrapRef}
          onWheel={handleTimelineWheel}
          className="flex-1 min-w-0 min-h-0 overflow-x-auto overflow-y-auto select-none"
        >
          <div
            ref={trackAreaRef}
            className="relative min-h-full"
            style={{ width: `${innerWidthPct}%` }}
          >
            {/* Sticky Time Ruler */}
            <div
              onClick={handleRulerClick}
              className="sticky top-0 z-30 h-6 border-b border-zinc-800/70 bg-zinc-900/95 backdrop-blur-sm cursor-pointer"
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 flex flex-col justify-end pb-0.5 border-l border-zinc-700/60 pl-1 text-[9px] font-mono text-zinc-400 pointer-events-none"
                  style={{ left: `${timeToPct(t)}%` }}
                >
                  <span>{formatTime(t, tickStep < 1)}</span>
                </div>
              ))}
            </div>

            {/* Active Work Area Highlight Backdrop */}
            {activeClip && (
              <div
                className="pointer-events-none absolute top-6 bottom-0 bg-violet-500/10 border-x border-violet-400/50 z-0"
                style={{
                  left: `${timeToPct(activeClip.start_time)}%`,
                  width: `${Math.max(0.3, timeToPct(activeClip.end_time) - timeToPct(activeClip.start_time))}%`,
                }}
              />
            )}

            {/* Editable Captions Track Row */}
            <div
              onClick={handleRulerClick}
              className="relative h-10 border-b border-zinc-800/80 bg-amber-500/[0.03]"
            >
              {captionBlocks.map((block) => {
                const leftPct = timeToPct(block.start);
                const widthPct = Math.max(0.8, timeToPct(block.end) - leftPct);
                return (
                  <div
                    key={block.key}
                    onPointerDown={(e) => startCaptionDrag(e, block, "move")}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingBlock(block);
                      setEditingText(block.text);
                    }}
                    title={`${block.text} (${formatTime(block.start, true)}–${formatTime(block.end, true)}) — Drag to move, edges to resize, double-click to edit`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className="absolute top-1 bottom-1 rounded-md border border-amber-400/60 bg-amber-500/20 hover:bg-amber-500/30 flex items-center overflow-hidden cursor-grab active:cursor-grabbing z-10"
                  >
                    <div
                      onPointerDown={(e) => startCaptionDrag(e, block, "start")}
                      className="w-1.5 h-full bg-amber-300/80 hover:bg-amber-200 cursor-ew-resize shrink-0"
                    />
                    <span className="px-1.5 text-[10px] font-medium text-amber-100 truncate flex-1">
                      {block.text}
                    </span>
                    <div
                      onPointerDown={(e) => startCaptionDrag(e, block, "end")}
                      className="w-1.5 h-full bg-amber-300/80 hover:bg-amber-200 cursor-ew-resize shrink-0"
                    />
                  </div>
                );
              })}
            </div>

            {/* Clip Layer Bars */}
            {clips.map((clip, idx) => {
              const isActive = clip.id === activeClip?.id;
              const color = LAYER_COLORS[idx % LAYER_COLORS.length];
              const leftPct = timeToPct(clip.start_time);
              const widthPct = Math.max(0.8, timeToPct(clip.end_time) - leftPct);

              return (
                <div
                  key={clip.id}
                  onClick={handleRulerClick}
                  className="relative h-8 border-b border-zinc-900/80"
                >
                  <div
                    onPointerDown={(e) => {
                      if (!isActive) {
                        onSelectClip(clip.id);
                      } else {
                        startHandleDrag(e, clip, "move");
                      }
                    }}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: isActive ? `${color}55` : `${color}28`,
                      borderColor: isActive ? color : `${color}88`,
                    }}
                    className={`absolute top-1 bottom-1 rounded-md border flex items-center overflow-hidden cursor-grab active:cursor-grabbing z-10 ${
                      isActive ? "ring-1 ring-white/40" : "hover:opacity-90"
                    }`}
                  >
                    {isActive && (
                      <div
                        onPointerDown={(e) => startHandleDrag(e, clip, "start")}
                        className="w-2.5 h-full bg-white/90 hover:bg-white cursor-ew-resize shrink-0 flex items-center justify-center"
                      >
                        <div className="w-0.5 h-3 bg-zinc-900 rounded-full" />
                      </div>
                    )}
                    <span className="px-2 text-[10px] font-medium text-white truncate flex-1">
                      {clip.title}
                    </span>
                    {isActive && (
                      <div
                        onPointerDown={(e) => startHandleDrag(e, clip, "end")}
                        className="w-2.5 h-full bg-white/90 hover:bg-white cursor-ew-resize shrink-0 flex items-center justify-center"
                      >
                        <div className="w-0.5 h-3 bg-zinc-900 rounded-full" />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Playhead */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-rose-400 z-40"
              style={{ left: `${timeToPct(currentTime)}%` }}
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-rose-400 rotate-45 -mt-0.5 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Time Zoom Slider Bar */}
      <div className="shrink-0 h-8 border-t border-zinc-800/80 bg-zinc-900/50 px-4 flex items-center justify-between gap-3 text-[11px]">
        <div className="flex items-center gap-2 text-zinc-400">
          <span className="hidden sm:inline">Tip: Double-click any caption block to rewrite or add missed words · Ctrl+Scroll to zoom</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeClip && (
            <button
              onClick={focusActiveClip}
              title="Zoom & scroll to active clip"
              className="flex items-center gap-1 rounded px-2 py-0.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
            >
              <Crosshair className="w-3 h-3 text-violet-400" />
              Focus Clip
            </button>
          )}
          <button
            onClick={() => setTimeZoom((z) => Math.max(1, Number((z - 0.5).toFixed(2))))}
            className="p-0.5 text-zinc-400 hover:text-white"
            title="Zoom out timeline"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={1}
            max={20}
            step={0.25}
            value={timeZoom}
            onChange={(e) => setTimeZoom(parseFloat(e.target.value))}
            className="w-28 sm:w-40"
            title="Time Zoom Slider"
          />
          <button
            onClick={() => setTimeZoom((z) => Math.min(20, Number((z + 0.5).toFixed(2))))}
            className="p-0.5 text-zinc-400 hover:text-white"
            title="Zoom in timeline"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setTimeZoom(1)}
            className="font-mono text-zinc-300 hover:text-white min-w-[36px] text-right"
            title="Reset time zoom to Fit"
          >
            {timeZoom.toFixed(1)}×
          </button>
        </div>
      </div>

      {/* Inline Caption Block Editor Popover Modal */}
      {editingBlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">Edit Caption Block</h3>
                <p className="text-[11px] font-mono text-zinc-400">
                  {formatTime(editingBlock.start, true)} – {formatTime(editingBlock.end, true)}
                </p>
              </div>
              <button
                onClick={() => setEditingBlock(null)}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={2}
              autoFocus
              value={editingText}
              onChange={(e) => setEditingText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSaveBlockEdit();
                }
              }}
              placeholder="Type words here (add any missed words separated by spaces)"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
            />
            <div className="flex items-center justify-between">
              <button
                onClick={handleDeleteBlock}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setEditingBlock(null)}
                  className="rounded-lg px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveBlockEdit}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-zinc-950"
                >
                  Save Caption
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
