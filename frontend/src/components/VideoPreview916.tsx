import { useMemo, useRef, useState } from "react";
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
import { getCaptionTemplate } from "../constants/captionTemplates";
import { formatTime } from "../constants/defaults";
import type { ClipModel, WordToken } from "../types";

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

interface DisplayWord {
  id: number;
  start: number;
  end: number;
  text: string;
}

function groupWords(words: DisplayWord[], wordsPerLine: number): DisplayWord[][] {
  if (words.length === 0) return [];
  const groups: DisplayWord[][] = [];
  let current: DisplayWord[] = [];
  for (const w of words) {
    let shouldBreak = false;
    if (current.length > 0) {
      const prev = current[current.length - 1];
      if (current.length >= wordsPerLine) shouldBreak = true;
      else if (w.start - prev.end > 0.65) shouldBreak = true;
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
  const template = getCaptionTemplate(clip?.caption_template_id ?? "hormozi_pop");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panMode, setPanMode] = useState(false);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const didDragRef = useRef(false);

  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 3;

  const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(z.toFixed(2))));

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const adjustZoom = (delta: number) => {
    setZoom((z) => clampZoom(z + delta));
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.12 : -0.12;
    setZoom((z) => clampZoom(z + step));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    // Allow panning with Hand tool active OR middle mouse button OR Alt+drag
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
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        didDragRef.current = true;
      }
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
  const uppercase =
    clip?.caption_overrides.uppercase !== null && clip?.caption_overrides.uppercase !== undefined
      ? clip.caption_overrides.uppercase
      : template.uppercase;
  const wordsPerLine = clip?.caption_overrides.words_per_line ?? template.wordsPerLine;

  // Words inside the active clip work area with user overrides applied
  const clipWords = useMemo<DisplayWord[]>(() => {
    if (!clip) return [];
    const hidden = new Set(clip.caption_overrides.hidden_word_ids ?? []);
    const overrides = clip.caption_overrides.word_texts ?? {};
    return words
      .filter((w) => {
        if (hidden.has(w.id)) return false;
        const mid = (w.start + w.end) / 2;
        return mid >= clip.start_time && mid <= clip.end_time;
      })
      .map((w) => ({
        id: w.id,
        start: w.start,
        end: w.end,
        text: (overrides[String(w.id)] ?? w.text).trim(),
      }))
      .filter((w) => w.text.length > 0);
  }, [clip, words]);

  const captionGroups = useMemo(() => groupWords(clipWords, wordsPerLine), [clipWords, wordsPerLine]);

  // Find active group & word for current playback time
  const activeState = useMemo(() => {
    for (const group of captionGroups) {
      const gStart = group[0].start - 0.05;
      const gEnd = group[group.length - 1].end + 0.12;
      if (currentTime >= gStart && currentTime <= gEnd) {
        let activeIdx = group.findIndex((w) => currentTime >= w.start - 0.03 && currentTime <= w.end + 0.06);
        if (activeIdx === -1) {
          // Pick closest preceding word inside group
          for (let i = group.length - 1; i >= 0; i--) {
            if (currentTime >= group[i].start) {
              activeIdx = i;
              break;
            }
          }
          if (activeIdx === -1) activeIdx = 0;
        }
        return { group, activeIdx };
      }
    }
    return null;
  }, [captionGroups, currentTime]);

  const showHook =
    !!clip &&
    clip.hook_enabled &&
    clip.hook_text.trim().length > 0 &&
    currentTime >= clip.start_time &&
    currentTime <= clip.start_time + clip.hook_duration;

  // object-position maps crop_x [-1, +1] -> [0%, 100%]
  const objectPosX = `${((clip?.crop_x ?? 0) + 1) * 50}%`;
  const isBlur = clip?.crop_mode === "blur";

  const handleVideoTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    if (clip && isPlaying && v.currentTime >= clip.end_time) {
      v.currentTime = clip.start_time;
      v.play().catch(() => {});
    }
    onTimeUpdate(v.currentTime);
  };

  return (
    <div className="flex flex-col items-center justify-center h-full w-full min-h-0 px-4 py-3 select-none overflow-hidden">
      {/* 9:16 Stage scales dynamically when the work area is resized; supports viewport zoom & pan */}
      <div
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) resetView();
        }}
        className={`relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden rounded-2xl ${
          panMode
            ? isDraggingPan
              ? "cursor-grabbing"
              : "cursor-grab"
            : ""
        }`}
      >
        <div
          onClick={() => {
            if (panMode || didDragRef.current) return;
            onTogglePlay();
          }}
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: "center center",
          }}
          className={`relative aspect-[9/16] h-full max-h-full max-w-full rounded-2xl overflow-hidden bg-black border border-zinc-800 shadow-[0_20px_60px_rgba(0,0,0,0.65)] ${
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
          className={`relative z-10 w-full h-full transition-all duration-150 ${
            isBlur ? "object-contain" : "object-cover"
          }`}
          style={{ objectPosition: isBlur ? "center" : `${objectPosX} center` }}
        />

        {/* Subtle platform safe-zone overlay indicator */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/40 to-transparent z-20" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/50 to-transparent z-20" />

        {/* Hook Text Overlay */}
        {showHook && clip && (
          <div className="pointer-events-none absolute inset-x-4 top-[11%] z-30 flex justify-center">
            <div className="rounded-lg bg-black/80 px-3 py-1.5 text-center shadow-xl border border-white/10">
              <span
                className="text-sm font-black tracking-tight text-white leading-snug"
                style={{ fontFamily: '"Arial Black", Impact, sans-serif' }}
              >
                {clip.hook_text}
              </span>
            </div>
          </div>
        )}

        {/* Live Word-by-Word Caption Overlay */}
        {activeState && (
          <div
            className={`pointer-events-none absolute inset-x-3 z-30 flex justify-center ${
              template.position === "center" ? "top-1/2 -translate-y-1/2" : "bottom-[20%]"
            }`}
          >
            <div
              className="flex flex-wrap justify-center items-center gap-x-1.5 gap-y-0.5 text-center px-2.5 py-1 rounded-lg max-w-[94%]"
              style={{
                backgroundColor: template.bgBox ? template.bgColor : "transparent",
                fontFamily: template.fontFamily,
                fontSize: `${template.fontSizePx}px`,
                fontWeight: template.bold ? 900 : 500,
                lineHeight: 1.15,
              }}
            >
              {activeState.group.map((w, idx) => {
                const isActive = idx === activeState.activeIdx;
                const display = uppercase ? w.text.toUpperCase() : w.text;
                return (
                  <span
                    key={w.id}
                    className="inline-block transition-transform duration-75"
                    style={{
                      color: isActive ? template.highlightColor : template.primaryColor,
                      transform: isActive ? "scale(1.1)" : "scale(1)",
                      textShadow: template.bgBox
                        ? "none"
                        : `0 2px 0 ${template.outlineColor}, 2px 0 0 ${template.outlineColor}, -2px 0 0 ${template.outlineColor}, 0 -2px 0 ${template.outlineColor}, 0 4px 10px rgba(0,0,0,0.85)`,
                    }}
                  >
                    {display}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Center Play indicator when paused */}
        {!isPlaying && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="w-12 h-12 rounded-full bg-black/60 backdrop-blur-sm border border-white/20 flex items-center justify-center">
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

        {/* Canvas Zoom & Pan Toolbar (preview only, does not affect export) */}
        <div
          className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 px-2 py-1.5"
          title="Preview zoom & pan (does not change exported MP4)"
        >
          <button
            onClick={() => setPanMode((p) => !p)}
            title={panMode ? "Pan tool active (drag to move preview, click to switch back to play)" : "Enable Hand / Pan tool (or hold Alt / middle-click & drag)"}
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
            onClick={() => adjustZoom(-0.15)}
            disabled={zoom <= MIN_ZOOM}
            title="Zoom out preview (or scroll down)"
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-35 transition"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={resetView}
            title="Click to reset zoom & pan to Fit"
            className="font-mono text-[11px] text-zinc-300 hover:text-white px-1.5 min-w-[44px] text-center transition"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={() => adjustZoom(0.15)}
            disabled={zoom >= MAX_ZOOM}
            title="Zoom in preview (or scroll up)"
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-35 transition"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {isViewTransformed && (
            <button
              onClick={resetView}
              title="Fit & center preview"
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
