import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, GripHorizontal, Layers } from "lucide-react";
import { LAYER_COLORS, formatTime } from "../constants/defaults";
import type { ClipModel } from "../types";

interface Props {
  clips: ClipModel[];
  activeClip: ClipModel | null;
  duration: number;
  currentTime: number;
  onSelectClip: (clipId: string) => void;
  onSeek: (time: number) => void;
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
  activeClip,
  duration,
  currentTime,
  onSelectClip,
  onSeek,
  onWorkAreaChange,
}: Props) {
  const trackAreaRef = useRef<HTMLDivElement>(null);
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

  const timeToPct = (t: number) => Math.max(0, Math.min(100, (t / safeDuration) * 100));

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

  // Generate 7 ruler ticks
  const ticks = Array.from({ length: 7 }, (_, i) => (safeDuration / 6) * i);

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
          onClick={handleRulerClick}
          className="relative flex-1 min-w-0 h-6 cursor-pointer"
        >
          {ticks.map((t, i) => (
            <div
              key={i}
              className="absolute top-0 bottom-0 flex flex-col justify-end pb-0.5 text-[10px] font-mono text-zinc-500"
              style={{
                left: `${timeToPct(t)}%`,
                transform: i === 6 ? "translateX(-100%)" : i === 0 ? "none" : "translateX(-50%)",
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
          </div>

          {/* Interactive Track Bars */}
          <div ref={trackAreaRef} className="relative flex-1 min-w-0 select-none">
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

            {/* Playhead */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-rose-400 z-20"
              style={{ left: `${timeToPct(currentTime)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
