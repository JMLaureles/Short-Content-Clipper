import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, GripHorizontal, Layers, ZoomIn, ZoomOut } from "lucide-react";
import { LAYER_COLORS, formatTime } from "../constants/defaults";
import type { AssetPlacementModel, CaptionCue, ClipModel } from "../types";

interface Props {
  clips: ClipModel[];
  captionCues: CaptionCue[];
  assetPlacements: AssetPlacementModel[];
  activeClip: ClipModel | null;
  duration: number;
  currentTime: number;
  onSelectClip: (clipId: string) => void;
  onSeek: (time: number) => void;
  onCaptionCuesChange: (cues: CaptionCue[]) => void;
  onWorkAreaStart: (clipId: string) => void;
  onWorkAreaChange: (clipId: string, start: number, end: number, commit: boolean) => void;
}

const HEIGHT_STORAGE_KEY = "content_clipper_timeline_height";
const MIN_HEIGHT = 128;
const DEFAULT_HEIGHT = 220;

function clampHeight(value: number): number {
  const maxAllowed = Math.max(MIN_HEIGHT + 80, Math.min(560, Math.floor(window.innerHeight * 0.6)));
  return Math.max(MIN_HEIGHT, Math.min(maxAllowed, Math.round(value)));
}

export function TimelineWorkArea({
  clips,
  captionCues,
  assetPlacements,
  activeClip,
  duration,
  currentTime,
  onSelectClip,
  onSeek,
  onCaptionCuesChange,
  onWorkAreaStart,
  onWorkAreaChange,
}: Props) {
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const trackScrollRef = useRef<HTMLDivElement>(null);
  const rulerScrollRef = useRef<HTMLDivElement>(null);
  const didDragCaptionCueRef = useRef(false);
  const [panelHeight, setPanelHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(HEIGHT_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_HEIGHT) return clampHeight(saved);
    } catch {
      // ignore storage errors
    }
    return DEFAULT_HEIGHT;
  });
  const [isResizing, setIsResizing] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [viewportWidth, setViewportWidth] = useState(0);

  useEffect(() => {
    const element = trackScrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setViewportWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onWinResize = () => setPanelHeight((h) => clampHeight(h));
    window.addEventListener("resize", onWinResize);
    return () => window.removeEventListener("resize", onWinResize);
  }, []);

  const startResizeDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = panelHeight;
    let latestHeight = startHeight;
    setIsResizing(true);

    const onMove = (ev: PointerEvent) => {
      // Dragging upward (negative deltaY) increases work area height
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
        // ignore storage errors
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const safeDuration = Math.max(duration, activeClip?.end_time ?? 10, 1);
  const timelineWidth = Math.max(1, viewportWidth) * timelineZoom;

  const timeToPct = (t: number) => Math.max(0, Math.min(100, (t / safeDuration) * 100));

  const syncHorizontalScroll = (
    source: React.RefObject<HTMLDivElement | null>,
    target: React.RefObject<HTMLDivElement | null>
  ) => {
    if (source.current && target.current) target.current.scrollLeft = source.current.scrollLeft;
  };

  const zoomTo = (nextZoom: number) => {
    const scroll = trackScrollRef.current;
    const playheadX = (currentTime / safeDuration) * timelineWidth;
    const playheadViewportX = scroll ? playheadX - scroll.scrollLeft : 0;
    setTimelineZoom(nextZoom);
    requestAnimationFrame(() => {
      const nextScroll = trackScrollRef.current;
      if (!nextScroll) return;
      const nextWidth = Math.max(1, viewportWidth) * nextZoom;
      const nextPlayheadX = (currentTime / safeDuration) * nextWidth;
      const maxScroll = Math.max(0, nextWidth - nextScroll.clientWidth);
      nextScroll.scrollLeft = Math.max(
        0,
        Math.min(maxScroll, nextPlayheadX - playheadViewportX)
      );
      if (rulerScrollRef.current) rulerScrollRef.current.scrollLeft = nextScroll.scrollLeft;
    });
  };

  const clientXToTime = (clientX: number): number => {
    const rect = trackAreaRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * safeDuration;
  };

  const startHandleDrag = (
    e: React.PointerEvent,
    clip: ClipModel,
    edge: "start" | "end" | "move"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onWorkAreaStart(clip.id);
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
        const t = clientXToTime(ev.clientX);
        latestStart = Math.max(0, Math.min(origEnd - 0.5, t));
      } else {
        const t = clientXToTime(ev.clientX);
        latestEnd = Math.min(safeDuration, Math.max(origStart + 0.5, t));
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

  const startCaptionCueDrag = (
    e: React.PointerEvent,
    cue: CaptionCue,
    edge: "start" | "end" | "move"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    didDragCaptionCueRef.current = false;
    const origX = e.clientX;
    const origStart = cue.start;
    const origEnd = cue.end;
    const width = trackAreaRef.current?.getBoundingClientRect().width || 1;
    let latestStart = origStart;
    let latestEnd = origEnd;

    const updateCue = () => {
      onCaptionCuesChange(
        captionCues.map((item) =>
          item.id === cue.id ? { ...item, start: latestStart, end: latestEnd } : item
        )
      );
    };

    const onMove = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - origX) > 2) didDragCaptionCueRef.current = true;
      const delta = ((ev.clientX - origX) / width) * safeDuration;
      if (edge === "move") {
        const length = origEnd - origStart;
        latestStart = Math.max(0, Math.min(safeDuration - length, origStart + delta));
        latestEnd = latestStart + length;
      } else if (edge === "start") {
        latestStart = Math.max(0, Math.min(origEnd - 0.05, clientXToTime(ev.clientX)));
      } else {
        latestEnd = Math.min(safeDuration, Math.max(origStart + 0.05, clientXToTime(ev.clientX)));
      }
      latestStart = Number(latestStart.toFixed(2));
      latestEnd = Number(latestEnd.toFixed(2));
      updateCue();
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      updateCue();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleRulerClick = (e: React.MouseEvent) => {
    const t = clientXToTime(e.clientX);
    onSeek(t);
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

  const targetTickSeconds = (safeDuration * 88) / timelineWidth;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(0.001, targetTickSeconds)));
  const tickStep =
    [1, 2, 5, 10].map((factor) => factor * magnitude).find((step) => step >= targetTickSeconds) ??
    magnitude * 10;
  const ticks = Array.from(
    { length: Math.floor(safeDuration / tickStep) + 1 },
    (_, index) => index * tickStep
  );
  if (ticks[ticks.length - 1] < safeDuration) ticks.push(safeDuration);

  return (
    <div
      className="shrink-0 border-t border-zinc-800 bg-zinc-950 flex flex-col min-h-0"
      style={{ height: `${panelHeight}px` }}
    >
      {/* Draggable Resize Handle */}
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
        title="Drag up/down to resize work area height (double-click to reset)"
        className={`h-2 shrink-0 flex items-center justify-center cursor-ns-resize transition select-none ${
          isResizing ? "bg-violet-500/40" : "bg-zinc-900/80 hover:bg-violet-500/25"
        }`}
      >
        <GripHorizontal
          className={`w-4 h-3 ${isResizing ? "text-violet-200" : "text-zinc-600"}`}
        />
      </div>

      {/* Work Area Bar Controls */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 py-1.5 border-b border-zinc-800/80 bg-zinc-900/40">
        <div className="flex items-center gap-2 text-xs text-zinc-300 min-w-0">
          <Layers className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="font-medium shrink-0">Work Area & Multi-Clip Layers</span>
          {activeClip && (
            <span className="text-zinc-500 truncate">
              — Drag handles to trim <strong className="text-zinc-300">{activeClip.title}</strong>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 text-[11px]">
          <button
            onClick={() => zoomTo(Math.max(1, Number((timelineZoom / 1.5).toFixed(2))))}
            disabled={timelineZoom <= 1}
            className="rounded bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 disabled:opacity-40"
            title="Zoom out timeline"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => {
              zoomTo(1);
              if (trackScrollRef.current) trackScrollRef.current.scrollLeft = 0;
              if (rulerScrollRef.current) rulerScrollRef.current.scrollLeft = 0;
            }}
            className="rounded bg-zinc-800 px-2 py-1 text-zinc-300 hover:bg-zinc-700"
            title="Fit the complete source timeline"
          >
            Fit
          </button>
          <span className="w-10 text-center font-mono text-zinc-400">
            {Math.round(timelineZoom * 100)}%
          </span>
          <button
            onClick={() => zoomTo(Math.min(8, Number((timelineZoom * 1.5).toFixed(2))))}
            disabled={timelineZoom >= 8}
            className="rounded bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 disabled:opacity-40"
            title="Zoom in timeline"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        {activeClip && (
          <div className="flex items-center gap-3 text-xs font-mono">
            <div className="flex items-center gap-1">
              <span className="text-zinc-500">IN</span>
              <button
                onClick={() => nudge("start", -0.5)}
                className="rounded bg-zinc-800 hover:bg-zinc-700 p-0.5 text-zinc-300"
                title="Shift start -0.5s"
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
                title="Shift start +0.5s"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <span className="text-zinc-500">OUT</span>
              <button
                onClick={() => nudge("end", -0.5)}
                className="rounded bg-zinc-800 hover:bg-zinc-700 p-0.5 text-zinc-300"
                title="Shift end -0.5s"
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
                title="Shift end +0.5s"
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

      {/* Sticky Time Ruler Header */}
      <div className="shrink-0 flex border-b border-zinc-800/70 bg-zinc-900/40 select-none">
        <div className="w-28 shrink-0 border-r border-zinc-800/80 px-2.5 h-6 flex items-center text-[10px] uppercase tracking-wider text-zinc-500">
          Timeline
        </div>
        <div
          ref={rulerScrollRef}
          onScroll={() => syncHorizontalScroll(rulerScrollRef, trackScrollRef)}
          className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden"
        >
          <div
            onClick={handleRulerClick}
            className="relative h-6 cursor-pointer"
            style={{ width: `${timelineWidth}px` }}
          >
            {ticks.map((t, i) => (
              <div
                key={i}
                className="absolute top-0 bottom-0 flex flex-col justify-end pb-0.5 text-[10px] font-mono text-zinc-500"
                style={{
                  left: `${timeToPct(t)}%`,
                  transform: i === ticks.length - 1 ? "translateX(-100%)" : i === 0 ? "none" : "translateX(-50%)",
                }}
              >
                <span>{formatTime(t)}</span>
              </div>
            ))}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-rose-400 z-20"
              style={{ left: `${timeToPct(currentTime)}%` }}
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-rose-400 rotate-45 -mt-0.5 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable Multi-Layer Track Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div className="flex min-h-full">
          {/* Track Labels */}
          <div className="w-28 shrink-0 border-r border-zinc-800/80 bg-zinc-950">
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
            <div className="w-full h-9 px-2.5 flex items-center text-left border-b border-zinc-900 text-cyan-300">
              <span className="w-2 h-2 rounded-sm bg-cyan-400 shrink-0" />
              <span className="ml-2 text-[11px] font-medium truncate">Captions</span>
            </div>
            {(["footage", "image", "audio"] as const).map((type) => (
              <div
                key={type}
                className={`w-full h-8 px-2.5 flex items-center gap-2 border-b border-zinc-900 ${
                  type === "audio" ? "text-amber-300" : "text-emerald-300"
                }`}
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-sm ${
                    type === "audio" ? "bg-amber-400" : "bg-emerald-400"
                  }`}
                />
                <span className="text-[11px] font-medium capitalize truncate">{type}</span>
              </div>
            ))}
          </div>

          {/* Interactive Track Bars */}
          <div
            ref={trackScrollRef}
            onScroll={() => syncHorizontalScroll(trackScrollRef, rulerScrollRef)}
            className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden"
          >
          <div
            ref={trackAreaRef}
            className="relative select-none"
            style={{ width: `${timelineWidth}px` }}
          >
            {/* Highlighted Active Work Area Backdrop */}
            {activeClip && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 bg-violet-500/10 border-x border-violet-400/50 z-0"
                style={{
                  left: `${timeToPct(activeClip.start_time)}%`,
                  width: `${Math.max(0.5, timeToPct(activeClip.end_time) - timeToPct(activeClip.start_time))}%`,
                }}
              />
            )}

            {/* Layer Bars */}
            {clips.map((clip, idx) => {
              const isActive = clip.id === activeClip?.id;
              const color = LAYER_COLORS[idx % LAYER_COLORS.length];
              const leftPct = timeToPct(clip.start_time);
              const widthPct = Math.max(1.2, timeToPct(clip.end_time) - leftPct);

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
                        title="Drag to set start point"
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
                        title="Drag to set end point"
                        className="w-2.5 h-full bg-white/90 hover:bg-white cursor-ew-resize shrink-0 flex items-center justify-center"
                      >
                        <div className="w-0.5 h-3 bg-zinc-900 rounded-full" />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="relative h-9 border-b border-zinc-900/80 bg-cyan-950/10">
              {captionCues.map((cue, index) => {
                const leftPct = timeToPct(cue.start);
                const widthPct = Math.max(0.7, timeToPct(cue.end) - leftPct);
                return (
                  <div
                    key={cue.id ?? `caption-${index}`}
                    onPointerDown={(event) => startCaptionCueDrag(event, cue, "move")}
                    onClick={() => {
                      if (didDragCaptionCueRef.current) {
                        didDragCaptionCueRef.current = false;
                        return;
                      }
                      onSeek(cue.start);
                    }}
                    title={`${formatTime(cue.start, true)}–${formatTime(cue.end, true)} ${cue.text}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className="absolute top-1 bottom-1 flex cursor-grab items-stretch overflow-hidden rounded border border-cyan-500/50 bg-cyan-500/20 text-left text-[9px] text-cyan-100 hover:bg-cyan-500/35 active:cursor-grabbing"
                  >
                    <div
                      onPointerDown={(event) => startCaptionCueDrag(event, cue, "start")}
                      title="Drag to change caption start"
                      className="w-1.5 shrink-0 cursor-ew-resize bg-cyan-300/50 hover:bg-cyan-200"
                    />
                    <span className="min-w-0 flex-1 truncate px-1 py-1">{cue.text}</span>
                    <div
                      onPointerDown={(event) => startCaptionCueDrag(event, cue, "end")}
                      title="Drag to change caption end"
                      className="w-1.5 shrink-0 cursor-ew-resize bg-cyan-300/50 hover:bg-cyan-200"
                    />
                  </div>
                );
              })}
            </div>

            {(["footage", "image", "audio"] as const).map((type) => (
              <div
                key={type}
                className={`relative h-8 border-b border-zinc-900/80 ${
                  type === "audio" ? "bg-amber-950/10" : "bg-emerald-950/10"
                }`}
              >
                {assetPlacements
                  .filter((placement) => placement.asset_type === type)
                  .map((placement) => {
                    const leftPct = timeToPct(placement.start_time);
                    const widthPct = Math.max(
                      0.8,
                      timeToPct(placement.end_time) - leftPct
                    );
                    return (
                      <button
                        key={placement.id}
                        type="button"
                        onClick={() => onSeek(placement.start_time)}
                        title={`${placement.filename} · ${formatTime(placement.start_time)}–${formatTime(placement.end_time)}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute top-1 bottom-1 truncate rounded border px-1 text-left text-[9px] ${
                          type === "audio"
                            ? "border-amber-500/60 bg-amber-500/25 text-amber-100"
                            : "border-emerald-500/60 bg-emerald-500/25 text-emerald-100"
                        } ${placement.enabled ? "" : "opacity-40"}`}
                      >
                        {placement.filename}
                      </button>
                    );
                  })}
              </div>
            ))}

            {/* Playhead */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-rose-400 z-20"
              style={{ left: `${timeToPct(currentTime)}%` }}
            />
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
