import { useEffect, useMemo, useRef, useState } from "react";
import {
  Hand,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { formatTime } from "../constants/defaults";
import type { ClipModel, WordToken } from "../types";
import {
  computeMaxCharsPerLine,
  computePreviewCaptionMetrics,
  getVisibleClipWords,
  groupWordsIntoLines,
  layoutGroupLines,
} from "../utils/captionLayout";

interface Props {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  videoUrl: string;
  clip: ClipModel | null;
  words: WordToken[];
  currentTime: number;
  isPlaying: boolean;
  muted: boolean;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onRestartClip: () => void;
  onTimeUpdate: (t: number) => void;
  onLoadedMetadata: (duration: number) => void;
}

export function VideoPreview916({
  videoRef,
  videoUrl,
  clip,
  words,
  currentTime,
  isPlaying,
  muted,
  onTogglePlay,
  onToggleMute,
  onRestartClip,
  onTimeUpdate,
  onLoadedMetadata,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 280, height: 498 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panMode, setPanMode] = useState(false);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const didDragRef = useRef(false);

  // Measure actual rendered video box so caption font sizes scale 1:1 with exported MP4
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [clip?.output_width, clip?.output_height]);

  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 3;
  const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(z.toFixed(2))));

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => clampZoom(z + (e.deltaY < 0 ? 0.12 : -0.12)));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    const shouldPan = panMode || e.button === 1 || e.altKey;
    if (!shouldPan) {
      didDragRef.current = false;
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origPan = { ...pan };
    didDragRef.current = false;
    setIsDraggingPan(true);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) didDragRef.current = true;
      setPan({ x: origPan.x + dx, y: origPan.y + dy });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setIsDraggingPan(false);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const isViewTransformed = zoom !== 1 || pan.x !== 0 || pan.y !== 0;

  const outW = clip?.output_width || 1080;
  const outH = clip?.output_height || 1920;
  const metrics = clip
    ? computePreviewCaptionMetrics(clip, stageSize.width, stageSize.height)
    : null;
  const template = metrics?.template ?? null;

  const uppercase =
    clip && template
      ? clip.caption_overrides.uppercase !== null && clip.caption_overrides.uppercase !== undefined
        ? clip.caption_overrides.uppercase
        : template.uppercase
      : true;
  const wordsPerLine = clip && template ? (clip.caption_overrides.words_per_line ?? template.wordsPerLine) : 3;

  const clipWords = useMemo(() => (clip ? getVisibleClipWords(clip, words) : []), [clip, words]);
  const captionGroups = useMemo(
    () => groupWordsIntoLines(clipWords, wordsPerLine),
    [clipWords, wordsPerLine]
  );

  const activeState = useMemo(() => {
    if (!metrics) return null;
    for (const group of captionGroups) {
      const gStart = group[0].start - 0.04;
      const gEnd = group[group.length - 1].end + 0.08;
      if (currentTime >= gStart && currentTime <= gEnd) {
        let activeIdx = group.findIndex((w) => currentTime >= w.start - 0.03 && currentTime <= w.end + 0.06);
        if (activeIdx === -1) {
          for (let i = group.length - 1; i >= 0; i--) {
            if (currentTime >= group[i].start) {
              activeIdx = i;
              break;
            }
          }
          if (activeIdx === -1) activeIdx = 0;
        }
        const maxChars = computeMaxCharsPerLine(
          metrics.outW,
          metrics.assFontSize * metrics.template.cssMetricRatio,
          uppercase
        );
        const lines = layoutGroupLines(group, uppercase, maxChars);
        return { lines, activeIdx };
      }
    }
    return null;
  }, [captionGroups, currentTime, metrics, uppercase]);

  const showHook =
    !!clip &&
    clip.hook_enabled &&
    clip.hook_text.trim().length > 0 &&
    currentTime >= clip.start_time &&
    currentTime <= clip.start_time + clip.hook_duration;

  const objectPosX = `${((clip?.crop_x ?? 0) + 1) * 50}%`;
  const objectPosY = `${((clip?.crop_y ?? 0) + 1) * 50}%`;
  const isBlur = clip?.crop_mode === "blur";

  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    if (clip && isPlaying) {
      const segs = clip.segments?.length ? clip.segments : [{ start: clip.start_time, end: clip.end_time }];
      // Skip across jump-cut gaps when clip has multiple segments
      if (segs.length > 1) {
        const curSegIdx = segs.findIndex((s) => v.currentTime >= s.start - 0.05 && v.currentTime <= s.end + 0.05);
        if (curSegIdx === -1) {
          const nextSeg = segs.find((s) => s.start > v.currentTime);
          v.currentTime = nextSeg ? nextSeg.start : segs[0].start;
        } else if (v.currentTime >= segs[curSegIdx].end) {
          const nextSeg = segs[curSegIdx + 1];
          v.currentTime = nextSeg ? nextSeg.start : segs[0].start;
        }
      } else if (v.currentTime >= clip.end_time) {
        v.currentTime = clip.start_time;
        v.play().catch(() => {});
      }
    }
    onTimeUpdate(v.currentTime);
  };

  return (
    <div className="flex flex-col items-center justify-center h-full w-full min-h-0 px-4 py-3 select-none overflow-hidden">
      {/* Dynamic aspect ratio viewport supporting preview zoom & pan */}
      <div
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) resetView();
        }}
        className={`relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden rounded-2xl ${
          panMode ? (isDraggingPan ? "cursor-grabbing" : "cursor-grab") : ""
        }`}
      >
        <div
          ref={stageRef}
          onClick={() => {
            if (panMode || didDragRef.current) return;
            onTogglePlay();
          }}
          style={{
            aspectRatio: `${outW} / ${outH}`,
            maxHeight: "100%",
            maxWidth: "100%",
            height: outH >= outW ? "100%" : "auto",
            width: outW > outH ? "100%" : "auto",
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: "center center",
          }}
          className={`relative rounded-xl overflow-hidden bg-black border border-zinc-800 shadow-[0_20px_60px_rgba(0,0,0,0.65)] ${
            panMode ? (isDraggingPan ? "cursor-grabbing" : "cursor-grab") : "cursor-pointer"
          }`}
        >
          {isBlur && (
            <div className="absolute inset-0 bg-zinc-900/90 flex items-center justify-center pointer-events-none">
              <div className="w-full h-full bg-gradient-to-b from-zinc-800/70 via-zinc-900/40 to-zinc-800/70 blur-xl scale-110" />
            </div>
          )}

          <video
            ref={videoRef}
            src={videoUrl}
            muted={muted}
            playsInline
            preload="auto"
            onTimeUpdate={handleVideoTimeUpdate}
            onLoadedMetadata={(e) => onLoadedMetadata(e.currentTarget.duration)}
            className={`relative z-10 w-full h-full ${isBlur ? "object-contain" : "object-cover"}`}
            style={{ objectPosition: isBlur ? "center center" : `${objectPosX} ${objectPosY}` }}
          />

          {/* Subtle safe-zone gradients */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[12%] bg-gradient-to-b from-black/35 to-transparent z-20" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[16%] bg-gradient-to-t from-black/45 to-transparent z-20" />

          {/* Opening Hook Text (anchored at 13% from top, matching ASS \an5\pos) */}
          {showHook && clip && metrics && (
            <div
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 w-[84%] flex justify-center"
              style={{ top: "13%" }}
            >
              <div
                className="rounded-md bg-black/65 px-2.5 py-1 text-center shadow-xl"
                style={{
                  fontFamily: '"Arial Black", Impact, sans-serif',
                  fontSize: `${metrics.hookCssFontSizePx}px`,
                  fontWeight: 900,
                  lineHeight: 1.15,
                  color: "#FFFFFF",
                }}
              >
                {clip.hook_text}
              </div>
            </div>
          )}

          {/* 1:1 WYSIWYG Captions Overlay (\an5\pos anchor + explicit identical line breaks) */}
          {activeState && metrics && template && (
            <div
              className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 w-[88%] flex flex-col items-center"
              style={{ top: `${metrics.yPct}%` }}
            >
              <div
                className="flex flex-col items-center text-center rounded-md"
                style={{
                  backgroundColor: template.bgBox ? template.bgColor : "transparent",
                  padding: template.bgBox ? "0.18em 0.35em" : 0,
                  fontFamily: template.fontFamily,
                  fontSize: `${metrics.cssFontSizePx}px`,
                  fontWeight: template.bold ? 900 : 400,
                  lineHeight: 1.12,
                }}
              >
                {activeState.lines.map((line, lineIdx) => (
                  <div key={lineIdx} className="whitespace-nowrap flex items-center justify-center gap-[0.26em]">
                    {line.map(({ idx, word, display }) => {
                      const isActive = idx === activeState.activeIdx;
                      const o = metrics.cssOutlinePx;
                      return (
                        <span
                          key={word.id}
                          style={{
                            color: isActive ? template.highlightColor : template.primaryColor,
                            textShadow: template.bgBox
                              ? "none"
                              : `0 ${o}px 0 ${template.outlineColor}, ${o}px 0 0 ${template.outlineColor}, -${o}px 0 0 ${template.outlineColor}, 0 -${o}px 0 ${template.outlineColor}, ${o}px ${o}px 0 ${template.outlineColor}, -${o}px ${o}px 0 ${template.outlineColor}, ${o}px -${o}px 0 ${template.outlineColor}, -${o}px -${o}px 0 ${template.outlineColor}, 0 ${o * 1.4}px ${o * 2}px rgba(0,0,0,0.8)`,
                          }}
                        >
                          {display}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Dimension pill */}
          <div className="pointer-events-none absolute top-2 right-2 z-30 rounded bg-black/55 px-1.5 py-0.5 text-[9px] font-mono text-zinc-300 border border-white/10">
            {outW}×{outH}
          </div>

          {!isPlaying && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="w-11 h-11 rounded-full bg-black/60 backdrop-blur-sm border border-white/20 flex items-center justify-center">
                <Play className="w-5 h-5 text-white ml-0.5" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport + Canvas Zoom/Pan Controls */}
      <div className="mt-3 shrink-0 flex flex-wrap items-center justify-center gap-2">
        <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3.5 py-1.5">
          <button
            onClick={onRestartClip}
            title="Jump to clip start"
            className="p-1 text-zinc-400 hover:text-white transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onTogglePlay}
            className="flex items-center justify-center w-8 h-8 rounded-full bg-violet-600 hover:bg-violet-500 text-white transition"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <div className="font-mono text-xs text-zinc-300 min-w-[116px] text-center">
            {formatTime(currentTime, true)}
            {clip && (
              <span className="text-zinc-500"> / {formatTime(clip.end_time, true)}</span>
            )}
          </div>
          <button
            onClick={onToggleMute}
            title={muted ? "Unmute" : "Mute"}
            className="p-1 text-zinc-400 hover:text-white transition"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div
          className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 px-2 py-1.5"
          title="Preview zoom & pan (does not change exported MP4)"
        >
          <button
            onClick={() => setPanMode((p) => !p)}
            title={panMode ? "Pan tool active (click to switch back)" : "Hand / Pan tool (or Alt/middle-click & drag)"}
            className={`rounded-lg p-1.5 transition ${
              panMode
                ? "bg-violet-600 text-white"
                : "text-zinc-400 hover:bg-zinc-800 hover:text-white"
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
          </button>
          <div className="h-4 w-px bg-zinc-800 mx-0.5" />
          <button
            onClick={() => setZoom((z) => clampZoom(z - 0.15))}
            disabled={zoom <= MIN_ZOOM}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-35 transition"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={resetView}
            className="font-mono text-[11px] text-zinc-300 hover:text-white px-1.5 min-w-[44px] text-center transition"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => setZoom((z) => clampZoom(z + 0.15))}
            disabled={zoom >= MAX_ZOOM}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-35 transition"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {isViewTransformed && (
            <button
              onClick={resetView}
              title="Reset view"
              className="rounded-lg p-1 text-cyan-400 hover:bg-zinc-800 hover:text-cyan-300 transition ml-0.5"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
