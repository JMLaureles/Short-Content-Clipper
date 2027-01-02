import { useEffect, useMemo, useReducer, useRef, useState } from "react";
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
import {
  getHookTransformOverride,
  hookTransformOverridesReducer,
  initialHookTransformOverridesState,
} from "../utils/hookTransformOverrides";
import { retainActivePlacementOverrides } from "../utils/placementOverrides";
import { selectionForPointerDown } from "../utils/selection";
import {
  ASSET_AUDIO_DRAG_TYPE,
  ASSET_DRAG_TYPE,
  getDraggedAssetId,
  normalizedCanvasPoint,
} from "../utils/assetDragDrop";
import { formatTime } from "../constants/defaults";
import type { AssetPlacementModel, ClipModel, WordToken } from "../types";

interface Props {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  videoUrl: string | null;
  clip: ClipModel | null;
  words: WordToken[];
  outputWidth: number;
  outputHeight: number;
  captionsEnabled: boolean;
  assetPlacements: AssetPlacementModel[];
  clipIds: string[];
  currentTime: number;
  isPlaying: boolean;
  muted: boolean;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onRestartClip: () => void;
  onTimeUpdate: (t: number) => void;
  onLoadedMetadata: (duration: number) => void;
  onUpdatePlacement?: (
    placementId: string,
    patch: Partial<Pick<AssetPlacementModel, "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height">>
  ) => void | Promise<void>;
  onUpdateClip?: (patch: Partial<ClipModel>) => void | Promise<void>;
  selectedIds?: Set<string>;
  onSelectionChange?: (ids: Set<string>) => void;
  onAssetDrop?: (assetId: string, x: number, y: number) => void;
  onContextMenu?: (event: React.MouseEvent, selectionId?: string | null) => void;
}

interface DisplayWord {
  id: number;
  start: number;
  end: number;
  text: string;
}

// Measured scale corrections for Chromium versus libass on the parity fixtures.
const CAPTION_FONT_PARITY_SCALE = 0.85;
const CAPTION_WIDTH_PARITY_SCALE = 0.846;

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

function layoutCaptionLines(
  words: DisplayWord[],
  maxCharsPerLine: number,
  uppercase: boolean
): DisplayWord[][] {
  const lines: DisplayWord[][] = [];
  let line: DisplayWord[] = [];
  let lineLength = 0;
  for (const word of words) {
    const text = uppercase ? word.text.toUpperCase() : word.text;
    const nextLength = lineLength + (line.length ? 1 : 0) + text.length;
    if (line.length && nextLength > maxCharsPerLine) {
      lines.push(line);
      line = [word];
      lineLength = text.length;
    } else {
      line.push(word);
      lineLength = nextLength;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

export function VideoPreview916({
  videoRef,
  videoUrl,
  clip,
  words,
  outputWidth,
  outputHeight,
  captionsEnabled,
  assetPlacements,
  clipIds,
  currentTime,
  isPlaying,
  muted,
  onTogglePlay,
  onToggleMute,
  onRestartClip,
  onTimeUpdate,
  onLoadedMetadata,
  onUpdatePlacement,
  onUpdateClip,
  selectedIds,
  onSelectionChange,
  onAssetDrop,
  onContextMenu,
}: Props) {
  const template = getCaptionTemplate(clip?.caption_template_id ?? "hormozi_pop");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panMode, setPanMode] = useState(false);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const [previewAreaSize, setPreviewAreaSize] = useState({ width: 0, height: 0 });
  const [canvasHeight, setCanvasHeight] = useState(0);
  const [canvasDropValidity, setCanvasDropValidity] = useState<"valid" | "invalid" | null>(null);
  const didDragRef = useRef(false);
  const previewAreaRef = useRef<HTMLDivElement>(null);
  const outputCanvasRef = useRef<HTMLDivElement>(null);
  const assetVideoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const assetAudioRefs = useRef<Record<string, HTMLAudioElement | null>>({});
  const [placementTransformOverrides, setPlacementTransformOverrides] = useState<
    Record<string, Partial<Pick<AssetPlacementModel, "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height">>>
  >({});
  const [hookTransformState, dispatchHookTransform] = useReducer(
    hookTransformOverridesReducer,
    initialHookTransformOverridesState
  );
  const hookTransformOverride = getHookTransformOverride(hookTransformState, clip?.id ?? null);
  const draggingTransformRef = useRef(false);
  const placementTransformVersionRef = useRef<Record<string, number>>({});
  const placementTransformSaveStateRef = useRef<Record<string, "pending" | "failed">>({});
  const hookTransformSequenceRef = useRef(0);

  useEffect(() => {
    const activeIds = assetPlacements.map((placement) => placement.id);
    setPlacementTransformOverrides((current) => {
      const next = retainActivePlacementOverrides(current, activeIds);
      Object.keys(current).forEach((id) => {
        if (!Object.hasOwn(next, id)) {
          delete placementTransformSaveStateRef.current[id];
          delete placementTransformVersionRef.current[id];
        }
      });
      return next;
    });
  }, [assetPlacements]);

  useEffect(() => {
    dispatchHookTransform({ type: "retain-clips", clipIds });
  }, [clipIds]);

  useEffect(() => {
    if (!clip || hookTransformState.saveStates[clip.id]) return;
    dispatchHookTransform({ type: "clear", clipId: clip.id });
  }, [
    clip?.id,
    clip?.hook_canvas_x,
    clip?.hook_canvas_y,
    clip?.hook_canvas_width,
    clip?.hook_canvas_height,
    hookTransformState.saveStates,
  ]);

  useEffect(() => {
    const previewArea = previewAreaRef.current;
    if (!previewArea) return;
    const observer = new ResizeObserver(([entry]) => {
      setPreviewAreaSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    observer.observe(previewArea);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const activeIds = new Set(
      assetPlacements
        .filter(
          (placement) =>
            placement.enabled &&
            currentTime >= placement.start_time &&
            currentTime <= placement.end_time
        )
        .map((placement) => placement.id)
    );
    for (const placement of assetPlacements) {
      const media =
        placement.asset_type === "audio"
          ? assetAudioRefs.current[placement.id]
          : placement.asset_type === "footage"
            ? assetVideoRefs.current[placement.id]
            : null;
      if (!media) continue;
      if (!activeIds.has(placement.id)) {
        media.pause();
        continue;
      }
      const targetTime =
        placement.asset_start_time + Math.max(0, currentTime - placement.start_time);
      if (Math.abs(media.currentTime - targetTime) > 0.35) {
        media.currentTime = targetTime;
      }
      if (placement.asset_type === "audio") {
        media.volume = Math.max(0, Math.min(1, placement.volume));
      }
      if (isPlaying) {
        void media.play().catch(() => {});
      } else {
        media.pause();
      }
    }
  }, [assetPlacements, currentTime, isPlaying]);

  useEffect(() => {
    const canvas = outputCanvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      setCanvasHeight(entry.contentRect.height);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const canvasScale =
    previewAreaSize.width > 0 && previewAreaSize.height > 0
      ? Math.min(
          previewAreaSize.width / outputWidth,
          previewAreaSize.height / outputHeight
        )
      : 1;
  const canvasWidth = outputWidth * canvasScale;
  const canvasDisplayHeight = outputHeight * canvasScale;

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
    if (e.button === 2) return;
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
  const maxCaptionChars = Math.max(
    8,
    Math.floor(
      (outputWidth - 2 * Math.round((70 * outputWidth) / 1080)) /
        (template.outputFontSize * (uppercase ? 0.66 : 0.54))
    )
  );
  const captionLines = activeState
    ? layoutCaptionLines(activeState.group, maxCaptionChars, uppercase)
    : [];
  const previewScale = canvasHeight / 1920;
  const captionFontSize =
    canvasHeight > 0
      ? template.outputFontSize * previewScale * CAPTION_FONT_PARITY_SCALE
      : template.fontSizePx;
  const outlineWidth = template.outputOutlineWidth * previewScale;
  const shadowSize = template.outputShadow * previewScale;

  const showHook =
    !!clip &&
    clip.hook_enabled &&
    clip.hook_visible &&
    clip.hook_text.trim().length > 0 &&
    currentTime >= (clip.hook_start_time ?? clip.start_time) &&
    currentTime <= (clip.hook_end_time ?? clip.start_time + clip.hook_duration);
  const activeAssetPlacements = assetPlacements.filter(
    (placement) =>
      placement.enabled &&
      currentTime >= placement.start_time &&
      currentTime <= placement.end_time
  ).sort((left, right) => (left.z_index ?? 0) - (right.z_index ?? 0));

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

  const startCanvasObjectDrag = (
    event: React.PointerEvent,
    placement: AssetPlacementModel,
    resize = false
  ) => {
    if (event.button !== 0) return;
    if (!onUpdatePlacement) return;
    event.preventDefault();
    event.stopPropagation();
    draggingTransformRef.current = true;
    const id = `placement:${placement.id}`;
    const currentSelection = selectedIds ?? new Set<string>();
    const nextSelection = selectionForPointerDown(currentSelection, id, event.shiftKey);
    if (nextSelection !== currentSelection) onSelectionChange?.(new Set(nextSelection));
    const canvas = outputCanvasRef.current?.getBoundingClientRect();
    if (!canvas) return;
    const originX = event.clientX;
    const originY = event.clientY;
    const origin = {
      x: placement.canvas_x,
      y: placement.canvas_y,
      w: placement.canvas_width,
      h: placement.canvas_height,
    };
    let finalPatch: Partial<Pick<AssetPlacementModel, "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height">> = {};
    const move = (ev: PointerEvent) => {
      if (resize) {
        const nextWidth = Math.max(0.05, Math.min(1 - origin.x, origin.w + (ev.clientX - originX) / canvas.width));
        const nextHeight = Math.max(0.05, Math.min(1 - origin.y, origin.h + (ev.clientY - originY) / canvas.height));
        finalPatch = {
          canvas_width: Number(nextWidth.toFixed(4)),
          canvas_height: Number(nextHeight.toFixed(4)),
        };
      } else {
        const nextX = Math.max(0, Math.min(1 - origin.w, origin.x + (ev.clientX - originX) / canvas.width));
        const nextY = Math.max(0, Math.min(1 - origin.h, origin.y + (ev.clientY - originY) / canvas.height));
        finalPatch = {
          canvas_x: Number(nextX.toFixed(4)),
          canvas_y: Number(nextY.toFixed(4)),
        };
      }
      setPlacementTransformOverrides((current) => ({
        ...current,
        [placement.id]: {
          ...current[placement.id],
          ...finalPatch,
        },
      }));
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      draggingTransformRef.current = false;
      if (Object.keys(finalPatch).length > 0) {
        const version = (placementTransformVersionRef.current[placement.id] ?? 0) + 1;
        placementTransformVersionRef.current[placement.id] = version;
        placementTransformSaveStateRef.current[placement.id] = "pending";
        Promise.resolve(onUpdatePlacement(placement.id, finalPatch)).then(() => {
          if (placementTransformVersionRef.current[placement.id] !== version) return;
          delete placementTransformSaveStateRef.current[placement.id];
          setPlacementTransformOverrides((current) => {
            if (!current[placement.id]) return current;
            const next = { ...current };
            delete next[placement.id];
            return next;
          });
        }).catch(() => {
          if (placementTransformVersionRef.current[placement.id] === version) {
            placementTransformSaveStateRef.current[placement.id] = "failed";
          }
        });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const startHookDrag = (event: React.PointerEvent, resize = false) => {
    if (event.button !== 0) return;
    if (!clip || !onUpdateClip) return;
    event.preventDefault();
    event.stopPropagation();
    draggingTransformRef.current = true;
    const selectionId = `hook:${clip.id}`;
    const currentSelection = selectedIds ?? new Set<string>();
    const nextSelection = selectionForPointerDown(
      currentSelection,
      selectionId,
      event.shiftKey
    );
    if (nextSelection !== currentSelection) onSelectionChange?.(new Set(nextSelection));
    const canvas = outputCanvasRef.current?.getBoundingClientRect();
    if (!canvas) return;
    const originX = event.clientX;
    const originY = event.clientY;
    const origin = {
      x: hookTransformOverride?.hook_canvas_x ?? clip.hook_canvas_x ?? 0.1,
      y: hookTransformOverride?.hook_canvas_y ?? clip.hook_canvas_y ?? 0.12,
      w: hookTransformOverride?.hook_canvas_width ?? clip.hook_canvas_width ?? 0.8,
      h: hookTransformOverride?.hook_canvas_height ?? clip.hook_canvas_height ?? 0.12,
    };
    let finalPatch: Partial<Pick<ClipModel,
      "hook_canvas_x" | "hook_canvas_y" | "hook_canvas_width" | "hook_canvas_height">> = {};
    const move = (ev: PointerEvent) => {
      if (resize) {
        const nextWidth = Math.max(0.05, Math.min(1 - origin.x, origin.w + (ev.clientX - originX) / canvas.width));
        const nextHeight = Math.max(0.05, Math.min(1 - origin.y, origin.h + (ev.clientY - originY) / canvas.height));
        finalPatch = {
          hook_canvas_width: Number(nextWidth.toFixed(4)),
          hook_canvas_height: Number(nextHeight.toFixed(4)),
        };
      } else {
        const nextX = Math.max(0, Math.min(1 - origin.w, origin.x + (ev.clientX - originX) / canvas.width));
        const nextY = Math.max(0, Math.min(1 - origin.h, origin.y + (ev.clientY - originY) / canvas.height));
        finalPatch = {
          hook_canvas_x: Number(nextX.toFixed(4)),
          hook_canvas_y: Number(nextY.toFixed(4)),
        };
      }
      dispatchHookTransform({ type: "update", clipId: clip.id, patch: finalPatch });
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      draggingTransformRef.current = false;
      if (Object.keys(finalPatch).length > 0) {
        const clipId = clip.id;
        const version = ++hookTransformSequenceRef.current;
        dispatchHookTransform({ type: "save-started", clipId, version, patch: finalPatch });
        Promise.resolve(onUpdateClip(finalPatch)).then(() => {
          dispatchHookTransform({ type: "save-succeeded", clipId, version });
        }).catch(() => {
          dispatchHookTransform({ type: "save-failed", clipId, version });
        });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return (
    <div className="flex flex-col items-center justify-center h-full w-full min-h-0 px-4 py-3 select-none overflow-hidden">
      {/* Output-canvas preview scales with the work area; viewport pan/zoom stays separate. */}
      <div
        ref={previewAreaRef}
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
          ref={outputCanvasRef}
          onDragOver={(event) => {
            if (!Array.from(event.dataTransfer.types).includes(ASSET_DRAG_TYPE)) return;
            event.preventDefault();
            const isAudio = Array.from(event.dataTransfer.types).includes(ASSET_AUDIO_DRAG_TYPE);
            event.dataTransfer.dropEffect = isAudio ? "none" : "copy";
            setCanvasDropValidity(isAudio ? "invalid" : "valid");
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setCanvasDropValidity(null);
            }
          }}
          onDrop={(event) => {
            const assetId = getDraggedAssetId(event.dataTransfer);
            if (!assetId) return;
            event.preventDefault();
            event.stopPropagation();
            setCanvasDropValidity(null);
            const bounds = event.currentTarget.getBoundingClientRect();
            const point = normalizedCanvasPoint(event.clientX, event.clientY, bounds);
            onAssetDrop?.(assetId, point.x, point.y);
          }}
          onContextMenu={(event) => {
            const target = event.target;
            const selectable = target instanceof Element
              ? target.closest<HTMLElement>("[data-selection-id]")
              : null;
            onContextMenu?.(event, selectable?.dataset.selectionId ?? null);
          }}
          onClick={(event) => {
            if (panMode || didDragRef.current) return;
            if (event.target === event.currentTarget) onSelectionChange?.(new Set());
          }}
          className={`relative h-full max-h-full max-w-full rounded-2xl overflow-hidden bg-black border shadow-[0_20px_60px_rgba(0,0,0,0.65)] ${
            canvasDropValidity === "invalid"
              ? "border-rose-400 ring-2 ring-rose-500/50"
              : canvasDropValidity === "valid"
                ? "border-emerald-300 ring-2 ring-emerald-500/40"
                : "border-zinc-800"
          } ${
            panMode ? (isDraggingPan ? "cursor-grabbing" : "cursor-grab") : "cursor-pointer"
          }`}
          data-testid="caption-output-canvas"
          style={{
            width: `${canvasWidth}px`,
            height: `${canvasDisplayHeight}px`,
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: "center center",
          }}
        >
        {isBlur && (
          <div className="absolute inset-0 bg-zinc-900/90 flex items-center justify-center pointer-events-none">
            <div className="w-full h-full bg-gradient-to-b from-zinc-800/70 via-zinc-900/40 to-zinc-800/70 blur-xl scale-110" />
          </div>
        )}

        <video
          ref={videoRef}
          src={videoUrl ?? undefined}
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

        {activeAssetPlacements.map((placement) => {
          const displayPlacement = {
            ...placement,
            ...placementTransformOverrides[placement.id],
          };
          return displayPlacement.asset_type === "image" ? (
            <div
              key={placement.id}
              data-selection-id={`placement:${placement.id}`}
              onPointerDown={(event) => startCanvasObjectDrag(event, displayPlacement)}
              onClick={(event) => event.stopPropagation()}
              className={`absolute z-[15] cursor-move ${
                selectedIds?.has(`placement:${placement.id}`) ? "ring-2 ring-violet-300" : ""
              }`}
              style={{
                left: `${displayPlacement.canvas_x * 100}%`,
                top: `${displayPlacement.canvas_y * 100}%`,
                width: `${displayPlacement.canvas_width * 100}%`,
                height: `${displayPlacement.canvas_height * 100}%`,
                opacity: displayPlacement.opacity,
              }}
            >
              <img
                src={placement.asset_url}
                alt={placement.filename}
                draggable={false}
                className="pointer-events-none h-full w-full object-contain"
              />
              {selectedIds?.has(`placement:${placement.id}`) && (
                <div
                  onPointerDown={(event) => startCanvasObjectDrag(event, displayPlacement, true)}
                  className="absolute -right-1.5 -bottom-1.5 h-3 w-3 rounded-sm border border-white bg-violet-500 cursor-nwse-resize"
                />
              )}
            </div>
          ) : placement.asset_type === "footage" ? (
            <div
              key={placement.id}
              data-selection-id={`placement:${placement.id}`}
              onPointerDown={(event) => startCanvasObjectDrag(event, displayPlacement)}
              onClick={(event) => event.stopPropagation()}
              className={`absolute z-[15] cursor-move ${
                selectedIds?.has(`placement:${placement.id}`) ? "ring-2 ring-violet-300" : ""
              }`}
              style={{
                left: `${displayPlacement.canvas_x * 100}%`,
                top: `${displayPlacement.canvas_y * 100}%`,
                width: `${displayPlacement.canvas_width * 100}%`,
                height: `${displayPlacement.canvas_height * 100}%`,
                opacity: displayPlacement.opacity,
              }}
            >
              <video
                ref={(node) => {
                  assetVideoRefs.current[placement.id] = node;
                }}
                src={placement.asset_url}
                muted
                playsInline
                preload="auto"
                className="pointer-events-none h-full w-full object-contain"
              />
              {selectedIds?.has(`placement:${placement.id}`) && (
                <div
                  onPointerDown={(event) => startCanvasObjectDrag(event, displayPlacement, true)}
                  className="absolute -right-1.5 -bottom-1.5 h-3 w-3 rounded-sm border border-white bg-violet-500 cursor-nwse-resize"
                />
              )}
            </div>
          ) : (
            <audio
              key={placement.id}
              ref={(node) => {
                assetAudioRefs.current[placement.id] = node;
              }}
              src={placement.asset_url}
              preload="auto"
            />
          );
        })}

        {/* Subtle platform safe-zone overlay indicator */}
        <div
          data-testid="preview-safe-zone-guide"
          className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/40 to-transparent z-20"
        />
        <div
          data-testid="preview-safe-zone-guide"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/50 to-transparent z-20"
        />

        {/* Hook Text Overlay */}
        {showHook && clip && (
          <div
            data-selection-id={`hook:${clip.id}`}
            onPointerDown={(event) => startHookDrag(event)}
            onClick={(event) => event.stopPropagation()}
            className={`absolute z-30 flex cursor-move justify-center rounded-lg bg-black/80 px-3 py-1.5 text-center shadow-xl border border-white/10 ${
              selectedIds?.has(`hook:${clip.id}`) ? "ring-2 ring-amber-300" : ""
            }`}
            style={{
              left: `${((hookTransformOverride?.hook_canvas_x ?? clip.hook_canvas_x) ?? 0.1) * 100}%`,
              top: `${((hookTransformOverride?.hook_canvas_y ?? clip.hook_canvas_y) ?? 0.12) * 100}%`,
              width: `${((hookTransformOverride?.hook_canvas_width ?? clip.hook_canvas_width) ?? 0.8) * 100}%`,
              height: `${((hookTransformOverride?.hook_canvas_height ?? clip.hook_canvas_height) ?? 0.12) * 100}%`,
              transform: `rotate(${clip.hook_rotation ?? 0}deg)`,
            }}
          >
              <span
                className="m-auto text-sm font-black tracking-tight text-white leading-snug"
                style={{
                  fontFamily: '"Arial Black", Impact, sans-serif',
                  fontSize: `${Math.max(12, 58 * (canvasHeight / 1920) * Math.max(0.5, Math.min(2, (clip.hook_canvas_height ?? 0.12) / 0.12)))}px`,
                }}
              >
                {clip.hook_text}
              </span>
            {selectedIds?.has(`hook:${clip.id}`) && (
              <div
                onPointerDown={(event) => startHookDrag(event, true)}
                className="absolute -right-1.5 -bottom-1.5 h-3 w-3 rounded-sm border border-white bg-amber-500 cursor-nwse-resize"
              />
            )}
          </div>
        )}

        {/* Live Word-by-Word Caption Overlay */}
        {captionsEnabled && activeState && (
          <div
            className={`pointer-events-none absolute inset-x-3 z-30 flex justify-center ${
              template.position === "center" ? "top-1/2 -translate-y-1/2" : "bottom-[20%]"
            }`}
            style={
              template.position === "bottom"
                ? {
                    bottom: `${
                      (template.outputMarginV / 1920) * 100 +
                      template.previewBottomOffsetPercent
                    }%`,
                  }
                : undefined
            }
          >
            <div
              className="flex flex-col items-center text-center rounded-lg max-w-[94%]"
              style={{
                backgroundColor: template.bgBox ? template.bgColor : "transparent",
                fontFamily: template.fontFamily,
                fontSize: `${captionFontSize}px`,
                fontWeight: template.bold ? 900 : 500,
                lineHeight: 1.15,
                transform: `scaleX(${CAPTION_WIDTH_PARITY_SCALE})`,
                padding: template.bgBox ? `${outlineWidth * 4}px` : "4px 10px",
                borderRadius: template.bgBox ? `${outlineWidth * 2}px` : undefined,
              }}
            >
              {captionLines.map((line, lineIndex) => (
                <div key={lineIndex} className="flex flex-nowrap items-center justify-center whitespace-nowrap">
                  {line.map((word, wordIndex) => {
                    const activeIndex = activeState.group.findIndex((item) => item.id === word.id);
                    const isActive = activeIndex === activeState.activeIdx;
                    const display = uppercase ? word.text.toUpperCase() : word.text;
                    const popProgress = Math.max(
                      0,
                      Math.min(1, (currentTime - word.start) / 0.11)
                    );
                    const wordScale =
                      template.id === "word_by_word" && isActive
                        ? 1 + ((template.popScale - 100) / 100) * (1 - popProgress)
                        : 1;
                    return (
                      <span key={word.id}>
                        {wordIndex > 0 ? " " : ""}
                        <span
                          className="inline-block"
                          style={{
                            color: isActive ? template.highlightColor : template.primaryColor,
                            transform: `scale(${wordScale})`,
                            WebkitTextStroke: template.bgBox
                              ? "0 transparent"
                              : `${outlineWidth * 2}px ${template.outlineColor}`,
                            paintOrder: "stroke fill",
                            textShadow: template.bgBox
                              ? "none"
                              : `0 ${shadowSize}px ${shadowSize * 2}px rgba(0,0,0,0.85)`,
                          }}
                        >
                          {display}
                        </span>
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Center Play indicator when paused */}
        {!isPlaying && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div data-testid="preview-play-indicator" className="w-12 h-12 rounded-full bg-black/60 backdrop-blur-sm border border-white/20 flex items-center justify-center">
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
            title={isPlaying ? "Pause" : "Play"}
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
