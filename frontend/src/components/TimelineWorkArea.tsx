import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, EyeOff, GripHorizontal, Layers, ZoomIn, ZoomOut } from "lucide-react";
import { LAYER_COLORS, formatTime } from "../constants/defaults";
import {
  ASSET_DRAG_TYPE,
  draggedAssetType,
  getDraggedAssetId,
  timelineTimeAtClientX,
} from "../utils/assetDragDrop";
import { selectionAfterClick, selectionForPointerDown } from "../utils/selection";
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
  captionsEnabled: boolean;
  onToggleCaptions: () => void;
  onToggleClipEnabled: (clip: ClipModel) => void;
  onUpdateHook: (clipId: string, start: number, end: number) => void;
  onUpdatePlacement: (
    placementId: string,
    patch: Partial<AssetPlacementModel>
  ) => Promise<void>;
  selectedIds: Set<string>;
  onSelectionChange: (ids: Set<string>) => void;
  onAssetDrop: (assetId: string, time: number, trackId?: number) => void;
  onInvalidAssetDrop: (message: string) => void;
  onContextMenu: (event: React.MouseEvent, selectionId?: string | null) => void;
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
  captionsEnabled,
  onToggleCaptions,
  onToggleClipEnabled,
  onUpdateHook,
  onUpdatePlacement,
  selectedIds,
  onSelectionChange,
  onAssetDrop,
  onInvalidAssetDrop,
  onContextMenu,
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
  const [marqueeRect, setMarqueeRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [draggingPlayhead, setDraggingPlayhead] = useState(false);
  const [assetDropTime, setAssetDropTime] = useState<number | null>(null);
  const [assetDropInvalid, setAssetDropInvalid] = useState(false);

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
    return timelineTimeAtClientX(clientX, rect, safeDuration);
  };

  const toggleSelection = (id: string, addToSelection: boolean) => {
    onSelectionChange(selectionAfterClick(selectedIds, id, addToSelection));
  };

  const startPlacementDrag = (
    event: React.PointerEvent,
    placement: AssetPlacementModel,
    mode: "move" | "start" | "end"
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    toggleSelection(`placement:${placement.id}`, event.shiftKey);

    const originX = event.clientX;
    const originStart = placement.start_time;
    const originEnd = placement.end_time;
    const originTrack = placement.track_id ?? 0;
    let finalPatch: Partial<AssetPlacementModel> = {};
    let lastClientX = originX;
    let lastClientY = event.clientY;

    const onMove = (moveEvent: PointerEvent) => {
      lastClientX = moveEvent.clientX;
      lastClientY = moveEvent.clientY;
      const delta = ((moveEvent.clientX - originX) / timelineWidth) * safeDuration;
      if (mode === "move") {
        const duration = originEnd - originStart;
        const nextStart = Math.max(
          0,
          Math.min(safeDuration - duration, originStart + delta)
        );
        finalPatch = {
          start_time: Number(nextStart.toFixed(2)),
          end_time: Number((nextStart + duration).toFixed(2)),
        };
      } else if (mode === "start") {
        const nextStart = Math.max(
          0,
          Math.min(originEnd - 0.2, originStart + delta)
        );
        finalPatch = {
          start_time: Number(nextStart.toFixed(2)),
          asset_start_time: Math.max(
            0,
            placement.asset_start_time + (nextStart - originStart)
          ),
        };
      } else {
        const nextEnd = Math.max(
          originStart + 0.2,
          Math.min(safeDuration, originEnd + delta)
        );
        finalPatch = { end_time: Number(nextEnd.toFixed(2)) };
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (mode === "move") {
        const pointed = document.elementFromPoint(lastClientX, lastClientY);
        const lane = pointed?.closest<HTMLElement>("[data-asset-track-type]");
        if (
          lane &&
          lane.dataset.assetTrackType === placement.asset_type &&
          lane.dataset.assetTrackId
        ) {
          finalPatch.track_id = Number(lane.dataset.assetTrackId);
        } else {
          finalPatch.track_id = originTrack;
        }
      }
      if (Object.keys(finalPatch).length === 0) return;
      void onUpdatePlacement(placement.id, finalPatch).catch((error) => {
        onInvalidAssetDrop(
          error instanceof Error
            ? error.message
            : "Could not move or trim the placement."
        );
      });
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const startMarquee = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-timeline-item="true"]')) return;
    e.preventDefault();
    const trackRect = trackAreaRef.current?.getBoundingClientRect();
    if (!trackRect) return;
    const startX = e.clientX - trackRect.left;
    const startY = e.clientY - trackRect.top;
    const addToSelection = e.shiftKey;
    const initialSelection = addToSelection ? new Set(selectedIds) : new Set<string>();
    let lastEndX = startX;
    let lastEndY = startY;
    setMarqueeRect({ left: startX, top: startY, width: 0, height: 0 });
    const finish = (endX: number, endY: number) => {
      const left = Math.max(0, Math.min(startX, endX));
      const top = Math.max(0, Math.min(startY, endY));
      const right = Math.min(trackRect.width, Math.max(startX, endX));
      const bottom = Math.min(trackRect.height, Math.max(startY, endY));
      const rect = new DOMRect(trackRect.left + left, trackRect.top + top, right - left, bottom - top);
      const next = new Set(initialSelection);
      trackAreaRef.current
        ?.querySelectorAll<HTMLElement>('[data-timeline-item="true"]')
        .forEach((item) => {
          const itemRect = item.getBoundingClientRect();
          const intersects =
            itemRect.left < rect.right &&
            itemRect.right > rect.left &&
            itemRect.top < rect.bottom &&
            itemRect.bottom > rect.top;
          if (!intersects) return;
          const id = item.dataset.selectionId;
          if (id) next.add(id);
        });
      onSelectionChange(next);
    };
    const onMove = (ev: PointerEvent) => {
      const endX = ev.clientX - trackRect.left;
      const endY = ev.clientY - trackRect.top;
      lastEndX = endX;
      lastEndY = endY;
      setMarqueeRect({
        left: Math.max(0, Math.min(startX, endX)),
        top: Math.max(0, Math.min(startY, endY)),
        width: Math.abs(endX - startX),
        height: Math.abs(endY - startY),
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      finish(lastEndX, lastEndY);
      setMarqueeRect(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const startPlayheadDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingPlayhead(true);
    const move = (ev: PointerEvent) => {
      const t = clientXToTime(ev.clientX);
      setHoverTime(t);
      onSeek(t);
    };
    const end = () => {
      setDraggingPlayhead(false);
      setHoverTime(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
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
  const assetTrackIds = (type: "footage" | "image" | "audio") =>
    Array.from(
      new Set(
        assetPlacements
          .filter((placement) => placement.asset_type === type)
          .map((placement) => placement.track_id ?? 0)
      )
    ).sort((a, b) => a - b);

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
          <input
            aria-label="Timeline zoom"
            type="range"
            min={1}
            max={8}
            step={0.05}
            value={timelineZoom}
            onChange={(event) => zoomTo(Number(event.target.value))}
            className="w-24 accent-violet-500"
          />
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
            onPointerMove={(event) => setHoverTime(clientXToTime(event.clientX))}
            onPointerLeave={() => {
              if (!draggingPlayhead) setHoverTime(null);
            }}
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
              onPointerDown={startPlayheadDrag}
              className="absolute top-0 bottom-0 w-2 -ml-1 cursor-ew-resize bg-transparent z-30"
              style={{ left: `${timeToPct(currentTime)}%` }}
            >
              <div className="absolute left-[3px] top-0 bottom-0 w-0.5 bg-rose-400" />
              <div className="w-2.5 h-2.5 -ml-[1px] bg-rose-400 rotate-45 -mt-0.5 rounded-[1px]" />
              {(hoverTime !== null || draggingPlayhead) && (
                <div className="absolute top-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-zinc-950 border border-zinc-700 px-1.5 py-0.5 font-mono text-[9px] text-rose-200">
                  {formatTime(hoverTime ?? currentTime, true)}
                </div>
              )}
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
                <div
                  key={clip.id}
                  onClick={() => onSelectClip(clip.id)}
                  role="button"
                  tabIndex={0}
                  className={`w-full h-8 px-2.5 flex items-center gap-2 text-left border-b border-zinc-900 transition ${
                    isActive ? "bg-violet-500/15 text-white" : "text-zinc-400 hover:bg-zinc-900/70"
                  }`}
                >
                  <button
                    type="button"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleClipEnabled(clip);
                    }}
                    className="shrink-0 text-zinc-500 hover:text-zinc-200"
                    title={clip.enabled ? "Hide clip" : "Show clip"}
                  >
                    {clip.enabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  </button>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                  <span className="text-[11px] font-medium truncate">Layer {idx + 1}</span>
                </div>
              );
            })}
            <div className="w-full h-9 px-2.5 flex items-center text-left border-b border-zinc-900 text-cyan-300">
              <button
                type="button"
                onClick={onToggleCaptions}
                className="mr-1.5 shrink-0 text-zinc-500 hover:text-zinc-200"
                title={captionsEnabled ? "Hide captions" : "Show captions"}
              >
                {captionsEnabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              </button>
              <span className="w-2 h-2 rounded-sm bg-cyan-400 shrink-0" />
              <span className="ml-2 text-[11px] font-medium truncate">Captions</span>
            </div>
            {clips.filter((clip) => clip.hook_text.trim() && clip.hook_enabled && (clip.hook_visible ?? true)).map((clip) => (
              <div
                key={`hook-label-${clip.id}`}
                className="w-full h-8 px-2.5 flex items-center gap-2 border-b border-zinc-900 text-amber-300"
              >
                <span className="h-2 w-2 rounded-sm bg-amber-400 shrink-0" />
                <span className="text-[11px] font-medium truncate">Hook · {clip.title}</span>
              </div>
            ))}
            {(["footage", "image", "audio"] as const).flatMap((type) => {
              const trackIds = assetTrackIds(type);
              const displayTrackIds = trackIds.length ? trackIds : [0];
              return displayTrackIds.map((trackId) => (
                <div
                  key={`${type}-${trackId}`}
                  className={`w-full h-8 px-2.5 flex items-center gap-2 border-b border-zinc-900 ${
                    type === "audio" ? "text-amber-300" : "text-emerald-300"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-sm ${
                      type === "audio" ? "bg-amber-400" : "bg-emerald-400"
                    }`}
                  />
                  <span className="text-[11px] font-medium capitalize truncate">
                    {type} {displayTrackIds.length > 1 ? `· ${trackId + 1}` : ""}
                  </span>
                </div>
              ));
            })}
          </div>

          {/* Interactive Track Bars */}
          <div
            ref={trackScrollRef}
            onScroll={() => syncHorizontalScroll(trackScrollRef, rulerScrollRef)}
            className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden"
          >
          <div
            ref={trackAreaRef}
            data-testid="timeline-drop-target"
            onContextMenu={(event) => {
              const target = event.target;
              if (target instanceof Element && target.closest('[data-timeline-item="true"]')) return;
              onContextMenu(event, null);
            }}
            onDragOver={(event) => {
              if (!Array.from(event.dataTransfer.types).includes(ASSET_DRAG_TYPE)) return;
              event.preventDefault();
              const assetType = draggedAssetType(event.dataTransfer.types);
              const lane = (event.target as Element).closest<HTMLElement>("[data-asset-track-type]");
              const wrongLane = !!lane && lane.dataset.assetTrackType !== assetType;
              const dropTime = clientXToTime(event.clientX);
              const invalidTime = dropTime >= safeDuration;
              event.dataTransfer.dropEffect = wrongLane || invalidTime ? "none" : "copy";
              setAssetDropInvalid(wrongLane || invalidTime);
              setAssetDropTime(dropTime);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setAssetDropTime(null);
                setAssetDropInvalid(false);
              }
            }}
            onDrop={(event) => {
              const assetId = getDraggedAssetId(event.dataTransfer);
              if (!assetId) return;
              event.preventDefault();
              const time = clientXToTime(event.clientX);
              const assetType = draggedAssetType(event.dataTransfer.types);
              const lane = (event.target as Element).closest<HTMLElement>("[data-asset-track-type]");
              setAssetDropTime(null);
              setAssetDropInvalid(false);
              if (lane && lane.dataset.assetTrackType !== assetType) {
                onInvalidAssetDrop(`Drop ${assetType ?? "this asset"} on a matching timeline track.`);
                return;
              }
              if (time >= safeDuration) {
                onInvalidAssetDrop("Drop assets before the end of the source timeline.");
                return;
              }
              onAssetDrop(assetId, time, lane ? Number(lane.dataset.assetTrackId) : undefined);
            }}
            onPointerDown={(event) => {
              startMarquee(event);
            }}
            className={`relative select-none ${
              assetDropTime !== null
                ? assetDropInvalid
                  ? "ring-1 ring-inset ring-rose-400/60"
                  : "ring-1 ring-inset ring-emerald-400/60"
                : ""
            }`}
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
            {marqueeRect && (
              <div
                className="pointer-events-none absolute z-40 border border-violet-300 bg-violet-500/15"
                style={{
                  left: `${marqueeRect.left}px`,
                  top: `${marqueeRect.top}px`,
                  width: `${marqueeRect.width}px`,
                  height: `${marqueeRect.height}px`,
                }}
              />
            )}
            {assetDropTime !== null && (
              <div
                className={`pointer-events-none absolute inset-y-0 z-40 border-l-2 ${
                  assetDropInvalid ? "border-rose-300" : "border-emerald-300"
                }`}
                style={{ left: `${timeToPct(assetDropTime)}%` }}
              >
                <span className={`absolute left-1 top-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] ${
                  assetDropInvalid ? "bg-rose-950 text-rose-200" : "bg-emerald-950 text-emerald-200"
                }`}>
                  {assetDropInvalid ? "Invalid drop target" : `Drop media · ${formatTime(assetDropTime, true)}`}
                </span>
              </div>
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
                    data-timeline-item="true"
                    data-selection-id={`clip:${clip.id}`}
                    onContextMenu={(event) => onContextMenu(event, `clip:${clip.id}`)}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      toggleSelection(`clip:${clip.id}`, e.shiftKey);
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
                    } ${selectedIds.has(`clip:${clip.id}`) ? "ring-2 ring-violet-300" : ""}`}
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
                    data-timeline-item="true"
                    data-selection-id={cue.id !== null ? `caption:${cue.id}` : undefined}
                    onContextMenu={(event) =>
                      cue.id !== null && onContextMenu(event, `caption:${cue.id}`)
                    }
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      if (cue.id !== null) toggleSelection(`caption:${cue.id}`, event.shiftKey);
                      startCaptionCueDrag(event, cue, "move");
                    }}
                    onClick={() => {
                      if (didDragCaptionCueRef.current) {
                        didDragCaptionCueRef.current = false;
                        return;
                      }
                      onSeek(cue.start);
                    }}
                    title={`${formatTime(cue.start, true)}–${formatTime(cue.end, true)} ${cue.text}`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    className={`absolute top-1 bottom-1 flex cursor-grab items-stretch overflow-hidden rounded border border-cyan-500/50 bg-cyan-500/20 text-left text-[9px] text-cyan-100 hover:bg-cyan-500/35 active:cursor-grabbing ${
                      cue.id !== null && selectedIds.has(`caption:${cue.id}`) ? "ring-2 ring-cyan-200" : ""
                    }`}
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

            {clips
              .filter((clip) => clip.hook_text.trim() && clip.hook_enabled && (clip.hook_visible ?? true))
              .map((clip) => {
                const start = clip.hook_start_time ?? clip.start_time;
                const end = clip.hook_end_time ?? Math.min(clip.end_time, start + clip.hook_duration);
                const leftPct = timeToPct(start);
                const widthPct = Math.max(0.8, timeToPct(end) - leftPct);
                return (
                  <div
                    key={`hook-${clip.id}`}
                    className="relative h-8 border-b border-zinc-900/80 bg-amber-950/10"
                  >
                    <div
                      data-timeline-item="true"
                      data-selection-id={`hook:${clip.id}`}
                      onContextMenu={(event) => onContextMenu(event, `hook:${clip.id}`)}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const selectionId = `hook:${clip.id}`;
                        const nextSelection = selectionForPointerDown(
                          selectedIds,
                          selectionId,
                          event.shiftKey
                        );
                        if (nextSelection !== selectedIds) {
                          onSelectionChange(new Set(nextSelection));
                        }
                        const origX = event.clientX;
                        const origStart = start;
                        const origEnd = end;
                        const width = trackAreaRef.current?.getBoundingClientRect().width || 1;
                        const move = (ev: PointerEvent) => {
                          const delta = ((ev.clientX - origX) / width) * safeDuration;
                          const length = origEnd - origStart;
                          const nextStart = Math.max(0, Math.min(safeDuration - length, origStart + delta));
                          onUpdateHook(clip.id, Number(nextStart.toFixed(2)), Number((nextStart + length).toFixed(2)));
                        };
                        const up = () => {
                          window.removeEventListener("pointermove", move);
                          window.removeEventListener("pointerup", up);
                        };
                        window.addEventListener("pointermove", move);
                        window.addEventListener("pointerup", up);
                      }}
                      title={`${clip.hook_text} · ${formatTime(start)}–${formatTime(end)}`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-1 bottom-1 cursor-grab truncate rounded border border-amber-500/60 bg-amber-500/25 px-1 text-left text-[9px] text-amber-100 ${
                        selectedIds.has(`hook:${clip.id}`) ? "ring-2 ring-amber-300" : ""
                      }`}
                    >
                      Hook: {clip.hook_text}
                    </div>
                  </div>
                );
              })}

            {(["footage", "image", "audio"] as const).flatMap((type) => {
              const trackIds = assetTrackIds(type);
              const displayTrackIds = trackIds.length ? trackIds : [0];
              return displayTrackIds.map((trackId) => (
                <div
                  key={`${type}-${trackId}`}
                  data-asset-track-type={type}
                  data-asset-track-id={trackId}
                  className={`relative h-8 border-b border-zinc-900/80 ${
                    type === "audio" ? "bg-amber-950/10" : "bg-emerald-950/10"
                  }`}
                >
                  {assetPlacements
                    .filter(
                      (placement) =>
                        placement.asset_type === type &&
                        (placement.track_id ?? 0) === trackId
                    )
                    .map((placement) => {
                    const leftPct = timeToPct(placement.start_time);
                    const widthPct = Math.max(
                      0.8,
                      timeToPct(placement.end_time) - leftPct
                    );
                    return (
                      <button
                        key={placement.id}
                        data-timeline-item="true"
                        data-selection-id={`placement:${placement.id}`}
                        onContextMenu={(event) =>
                          onContextMenu(event, `placement:${placement.id}`)
                        }
                        type="button"
                        onPointerDown={(event) =>
                          startPlacementDrag(event, placement, "move")
                        }
                        onClick={() => onSeek(placement.start_time)}
                        title={`${placement.filename} · ${formatTime(placement.start_time)}–${formatTime(placement.end_time)}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute top-1 bottom-1 truncate rounded border px-1 text-left text-[9px] ${
                          type === "audio"
                            ? "border-amber-500/60 bg-amber-500/25 text-amber-100"
                            : "border-emerald-500/60 bg-emerald-500/25 text-emerald-100"
                        } ${placement.enabled ? "" : "opacity-40"} ${
                          selectedIds.has(`placement:${placement.id}`) ? "ring-2 ring-emerald-200" : ""
                        }`}
                      >
                        <span
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            event.preventDefault();
                            startPlacementDrag(event, placement, "start");
                          }}
                          className="absolute left-0 top-0 z-20 h-full w-1.5 cursor-ew-resize bg-white/20"
                          title="Trim placement start"
                        />
                        {placement.filename}
                        <span
                          onPointerDown={(event) => {
                            event.stopPropagation();
                            event.preventDefault();
                            startPlacementDrag(event, placement, "end");
                          }}
                          className="absolute right-0 top-0 z-20 h-full w-1.5 cursor-ew-resize bg-white/20"
                          title="Trim placement end"
                        />
                      </button>
                    );
                  })}
                  {displayTrackIds.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {}}
                      className="absolute right-1 top-1 text-zinc-700"
                      title="Independent placement track"
                    >
                      <Eye className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ));
            })}

            {/* Playhead */}
            <div
              onPointerDown={startPlayheadDrag}
              onPointerMove={(event) => setHoverTime(clientXToTime(event.clientX))}
              onPointerLeave={() => {
                if (!draggingPlayhead) setHoverTime(null);
              }}
              className="absolute top-0 bottom-0 w-2 -ml-1 cursor-ew-resize z-30"
              style={{ left: `${timeToPct(currentTime)}%` }}
            >
              <div className="absolute left-[3px] top-0 bottom-0 w-0.5 bg-rose-400" />
              {(hoverTime !== null || draggingPlayhead) && (
                <div className="absolute top-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-zinc-950 border border-zinc-700 px-1.5 py-0.5 font-mono text-[9px] text-rose-200">
                  {formatTime(hoverTime ?? currentTime, true)}
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
