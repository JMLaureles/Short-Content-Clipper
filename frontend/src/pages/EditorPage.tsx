import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ClipboardCheck,
  ClipboardCopy,
  ClipboardPaste,
  CopyPlus,
  Download,
  Eraser,
  Loader2,
  Palette,
  Redo2,
  RefreshCw,
  Scissors,
  ListChecks,
  Settings,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { api, subscribeJobEvents } from "../api";
import { serializeByKey } from "../utils/serializeByKey";
import { CaptionsTab } from "../components/CaptionsTab";
import { AssetLibrary } from "../components/AssetLibrary";
import { AIProposalReview } from "../components/AIProposalReview";
import { ClipsPanel } from "../components/ClipsPanel";
import { ExportModal } from "../components/ExportModal";
import { getOutputDimensionError, OutputDimensionsControl } from "../components/OutputDimensionsControl";
import { StyleTab } from "../components/StyleTab";
import { TimelineWorkArea } from "../components/TimelineWorkArea";
import { VideoPreview916 } from "../components/VideoPreview916";
import {
  contextMenuSelection,
  insertionTime,
  nextAvailablePlacementTrack,
  partitionEditorSelection,
} from "../utils/editorCommands";
import { pasteCaptionGroup } from "../utils/captionPaste";
import { addAssetPlacement, removeAssetPlacement } from "../utils/editorData";
import { useEditorShortcuts } from "../hooks/useEditorShortcuts";
import { useEditorHistory } from "../hooks/useEditorHistory";
import { useEditorClipboard } from "../hooks/useEditorClipboard";
import { useEditorCommands } from "../hooks/useEditorCommands";
import {
  commitEditorHistoryMove,
  hasPendingEditorHistoryEdits,
  clipPatchChangesClip,
} from "../utils/editorHistory";
import type {
  AnalysisMode,
  CaptionCue,
  AssetPlacementModel,
  ProjectAssetModel,
  CaptionOverride,
  ClipModel,
  JobModel,
  ProjectDetailResponse,
  WordToken,
} from "../types";
import type { EditorSnapshot } from "../utils/editorHistory";

interface Props {
  projectId: string;
  onBack: () => void;
  onOpenSettings: () => void;
  onStartReanalyze: (projectTitle: string, jobId: string) => void;
}

interface EditorContextMenu {
  x: number;
  y: number;
  selectionIds: string[];
}

const CONTEXT_MENU_ACTIONS = {
  clip: ["split", "mute", "trim-to-playhead", "copy", "cut", "paste", "duplicate", "delete"],
  caption: ["edit-caption", "split-caption", "merge-caption", "copy", "cut", "paste", "duplicate", "delete"],
  placement: ["fit-canvas", "bring-forward", "send-backward", "copy", "cut", "paste", "duplicate", "delete"],
  hook: ["edit-hook", "copy", "cut", "paste", "duplicate", "delete"],
  empty: ["paste", "select-all"],
} as const;

const hasContextAction = (type: keyof typeof CONTEXT_MENU_ACTIONS, action: string) =>
  CONTEXT_MENU_ACTIONS[type].some((candidate) => candidate === action);

function snapshotEditor(data: ProjectDetailResponse): EditorSnapshot {
  return {
    clips: data.clips.map((clip) => ({
      ...clip,
      segments: clip.segments.map((segment) => ({ ...segment })),
      caption_overrides: {
        ...clip.caption_overrides,
        word_texts: { ...clip.caption_overrides.word_texts },
        hidden_word_ids: [...clip.caption_overrides.hidden_word_ids],
      },
    })),
    caption_cues: data.caption_cues.map((cue) => ({ ...cue })),
    asset_placements: data.asset_placements.map((placement) => ({ ...placement })),
  };
}

function clipUpdatePayload(clip: ClipModel): Partial<ClipModel> {
  return {
    layer_index: clip.layer_index,
    title: clip.title,
    hook_text: clip.hook_text,
    reason: clip.reason,
    score: clip.score,
    segments: clip.segments.map((segment) => ({ ...segment })),
    start_time: clip.start_time,
    end_time: clip.end_time,
    enabled: clip.enabled,
    crop_mode: clip.crop_mode,
    crop_x: clip.crop_x,
    caption_template_id: clip.caption_template_id,
    caption_overrides: {
      ...clip.caption_overrides,
      word_texts: { ...clip.caption_overrides.word_texts },
      hidden_word_ids: [...clip.caption_overrides.hidden_word_ids],
    },
    hook_enabled: clip.hook_enabled,
    hook_duration: clip.hook_duration,
    hook_track_id: clip.hook_track_id,
    hook_visible: clip.hook_visible,
    hook_start_time: clip.hook_start_time,
    hook_end_time: clip.hook_end_time,
    hook_canvas_x: clip.hook_canvas_x,
    hook_canvas_y: clip.hook_canvas_y,
    hook_canvas_width: clip.hook_canvas_width,
    hook_canvas_height: clip.hook_canvas_height,
    hook_rotation: clip.hook_rotation,
    auto_trim_pauses: clip.auto_trim_pauses,
    pause_threshold: clip.pause_threshold,
  };
}

export function EditorPage({ projectId, onBack, onOpenSettings, onStartReanalyze }: Props) {
  const [data, setData] = useState<ProjectDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<"captions" | "style" | "proposals" | "assets">("captions");
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [savingLabel, setSavingLabel] = useState<string | null>(null);
  const [outputSettingsOpen, setOutputSettingsOpen] = useState(false);
  const [outputWidthDraft, setOutputWidthDraft] = useState(1080);
  const [outputHeightDraft, setOutputHeightDraft] = useState(1920);
  const [analysisModeDraft, setAnalysisModeDraft] = useState<AnalysisMode>("transcript");
  const [frameIntervalDraft, setFrameIntervalDraft] = useState(2);
  const [frameMaxDraft, setFrameMaxDraft] = useState(24);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);
  const [proposalMessage, setProposalMessage] = useState<string | null>(null);
  const [assetMessage, setAssetMessage] = useState<string | null>(null);
  const [assetBusy, setAssetBusy] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<EditorContextMenu | null>(null);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportJob, setExportJob] = useState<JobModel | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const patchTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const captionSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportUnsubRef = useRef<(() => void) | null>(null);
  const dataRef = useRef<ProjectDetailResponse | null>(null);
  const patchBeforeRef = useRef<Record<string, EditorSnapshot>>({});
  const patchHistorySequenceRef = useRef<Record<string, number>>({});
  const patchRevisionRef = useRef<Record<string, number>>({});
  const pendingClipPatchRef = useRef<Record<string, Partial<ClipModel>>>({});
  const clipDragBeforeRef = useRef<Record<string, EditorSnapshot>>({});
  const captionEditBeforeRef = useRef<EditorSnapshot | null>(null);
  const captionEditSequenceRef = useRef<number | null>(null);
  const placementSaveSequenceRef = useRef<Record<string, number>>({});
  const placementSaveQueuesRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const clipSaveSequenceRef = useRef<Record<string, number>>({});
  const clipSaveQueuesRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const commandBusyRef = useRef(false);
  const {
    historyRef,
    initialize: initializeHistory,
    beginEdit,
    recordEdit,
    cancelEdit,
    reset: resetHistory,
  } = useEditorHistory();
  const {
    clipboardRef,
    clipboardVersion,
    setClipboard,
    preserveClipboard,
  } = useEditorClipboard();

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await api.getProject(projectId);
      dataRef.current = detail;
      setData(detail);
      initializeHistory(snapshotEditor(detail));
      if (detail.ai_proposals.some((proposal) => proposal.status === "pending")) {
        setRightTab("proposals");
      }
      setOutputWidthDraft(detail.project.output_width);
      setOutputHeightDraft(detail.project.output_height);
      setAnalysisModeDraft("transcript");
      setFrameIntervalDraft(detail.project.frame_interval_seconds ?? 2);
      setFrameMaxDraft(detail.project.frame_max_count ?? 24);
      setVideoDuration(detail.project.duration || 0);
      if (detail.clips.length > 0) {
        setActiveClipId((prev) =>
          prev && detail.clips.some((c) => c.id === prev) ? prev : detail.clips[0].id
        );
        setCurrentTime(detail.clips[0].start_time);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load project");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadDetail();
    return () => {
      exportUnsubRef.current?.();
      if (captionSaveTimerRef.current) clearTimeout(captionSaveTimerRef.current);
      Object.values(patchTimersRef.current).forEach(clearTimeout);
    };
  }, [loadDetail]);

  const activeClip = useMemo(
    () => data?.clips.find((c) => c.id === activeClipId) ?? data?.clips[0] ?? null,
    [data, activeClipId]
  );
  const clipIds = useMemo(
    () => data?.clips.map((clip) => clip.id) ?? [],
    [data?.clips]
  );

  const words: WordToken[] = (data?.caption_cues ?? [])
    .filter((cue): cue is CaptionCue & { id: number } => cue.id !== null)
    .map((cue) => ({ id: cue.id, start: cue.start, end: cue.end, text: cue.text }));
  const enabledCount = data?.clips.filter((c) => c.enabled).length ?? 0;
  const canSplitAtPlayhead =
    !!activeClip &&
    activeClip.segments.length === 1 &&
    currentTime > activeClip.start_time + 0.2 &&
    currentTime < activeClip.end_time - 0.2;

  const seekTo = useCallback((t: number) => {
    const v = videoRef.current;
    if (v) {
      v.currentTime = Math.max(0, t);
    }
    setCurrentTime(Math.max(0, t));
  }, []);

  const handleSelectClip = (clipId: string) => {
    setActiveClipId(clipId);
    const clip = data?.clips.find((c) => c.id === clipId);
    if (clip) {
      seekTo(clip.start_time);
    }
  };

  const restoreSnapshot = useCallback(
    async (snapshot: EditorSnapshot) => {
      const current = dataRef.current;
      if (!current) throw new Error("Project data is unavailable.");
      const response = await api.restoreTimeline(projectId, {
        clips: snapshot.clips,
        caption_cues: snapshot.caption_cues,
        placements: snapshot.asset_placements,
      });
      const restored = response.detail;
      if (response.skipped_asset_placements.length > 0) {
        const names = response.skipped_asset_placements
          .map((placement) => placement.filename)
          .join(", ");
        setAssetMessage(`Restored timeline; skipped placements whose assets are missing: ${names}`);
      }
      dataRef.current = restored;
      setData(restored);
      setActiveClipId((currentId) =>
        restored.clips.some((clip) => clip.id === currentId)
          ? currentId
          : restored.clips[0]?.id ?? null
      );
      return restored;
    },
    [projectId]
  );

  const applyHistory = useCallback(
    async (direction: "undo" | "redo") => {
      if (
        historyBusy ||
        commandBusyRef.current ||
        hasPendingEditorHistoryEdits(historyRef.current)
      ) return;
      const history = historyRef.current;
      const source = direction === "undo" ? history.past : history.future;
      const entry = source[source.length - 1];
      if (!entry) return;
      setHistoryBusy(true);
      try {
        const restored = await restoreSnapshot(
          direction === "undo" ? entry.before : entry.after
        );
        commitEditorHistoryMove(history, direction, entry, snapshotEditor(restored));
        setSavingLabel(direction === "undo" ? "Edit undone" : "Edit redone");
      } catch (e) {
        const message = e instanceof Error ? e.message : `Could not ${direction} edit.`;
        try {
          const refreshed = await api.getProject(projectId);
          dataRef.current = refreshed;
          setData(refreshed);
          history.present = snapshotEditor(refreshed);
        } catch (refreshError) {
          const refreshMessage = refreshError instanceof Error
            ? refreshError.message
            : "Project refresh failed.";
          setSavingLabel(`${message} The project could not be refreshed: ${refreshMessage}`);
          return;
        }
        setSavingLabel(message);
      } finally {
        setHistoryBusy(false);
      }
    },
    [historyBusy, restoreSnapshot]
  );

  const undoEdit = useCallback(() => void applyHistory("undo"), [applyHistory]);
  const redoEdit = useCallback(() => void applyHistory("redo"), [applyHistory]);

  const commitEditorCommand = useCallback(
    async (label: string, operation: () => Promise<string[] | void>) => {
      if (commandBusyRef.current || historyBusy) return;
      const beforeData = dataRef.current;
      if (!beforeData) return;
      const before = snapshotEditor(beforeData);
      const editSequence = beginEdit();
      commandBusyRef.current = true;
      setCommandBusy(true);
      setSavingLabel(`${label}...`);
      try {
        const nextSelection = await operation();
        const updated = await api.getProject(projectId);
        dataRef.current = updated;
        setData(updated);
        recordEdit(editSequence, before, snapshotEditor(updated));
        setSelectedIds(new Set(nextSelection ?? []));
        setActiveClipId((clipId) =>
          updated.clips.some((clip) => clip.id === clipId)
            ? clipId
            : updated.clips[0]?.id ?? null
        );
        setSavingLabel(`${label} complete`);
        setTimeout(
          () => setSavingLabel((value) => value === `${label} complete` ? null : value),
          1600
        );
      } catch (e) {
        const message = e instanceof Error ? e.message : `${label} failed.`;
        try {
          const updated = await api.getProject(projectId);
          dataRef.current = updated;
          setData(updated);
          recordEdit(editSequence, before, snapshotEditor(updated));
        } catch (refreshError) {
          cancelEdit(editSequence);
          const refreshMessage =
            refreshError instanceof Error ? refreshError.message : "Project refresh failed.";
          setError(`${message} The project could not be refreshed: ${refreshMessage}`);
        }
        setSavingLabel(message);
      } finally {
        commandBusyRef.current = false;
        setCommandBusy(false);
      }
    },
    [beginEdit, cancelEdit, historyBusy, projectId, recordEdit]
  );

  const copySelection = useCallback(
    (ids: Iterable<string> = selectedIds, duplicateHookAsClip = false) => {
      const current = dataRef.current;
      if (!current) return;
      const parts = partitionEditorSelection(ids);
      const selectedClipIds = new Set(parts.clips);
      const selectedClips = current.clips.filter((clip) => selectedClipIds.has(clip.id));
      const selectedHooks = current.clips.filter(
        (clip) => parts.hooks.includes(clip.id) && !selectedClipIds.has(clip.id)
      );
      const clips = duplicateHookAsClip
        ? [...selectedClips, ...selectedHooks]
        : selectedClips;
      setClipboard({
        clips: clips.map((clip) => ({
          ...clip,
          segments: clip.segments.map((segment) => ({ ...segment })),
          caption_overrides: {
            ...clip.caption_overrides,
            word_texts: { ...clip.caption_overrides.word_texts },
            hidden_word_ids: [...clip.caption_overrides.hidden_word_ids],
          },
        })),
        captions: current.caption_cues
          .filter((cue) => cue.id !== null && parts.captions.includes(cue.id))
          .map((cue) => ({ ...cue })),
        placements: current.asset_placements
          .filter((placement) => parts.placements.includes(placement.id))
          .map((placement) => ({ ...placement })),
        hooks: duplicateHookAsClip ? [] : selectedHooks,
      });
    },
    [selectedIds, setClipboard]
  );

  const selectableIds = useCallback(() => {
    const current = dataRef.current;
    if (!current) return [];
    return [
      ...current.clips.map((clip) => `clip:${clip.id}`),
      ...current.clips
        .filter((clip) => clip.hook_enabled && clip.hook_text.trim() && (clip.hook_visible ?? true))
        .map((clip) => `hook:${clip.id}`),
      ...current.caption_cues
        .filter((cue): cue is CaptionCue & { id: number } => cue.id !== null)
        .map((cue) => `caption:${cue.id}`),
      ...current.asset_placements.map((placement) => `placement:${placement.id}`),
    ];
  }, []);

  const deleteSelection = useCallback(
    async (ids: Iterable<string> = selectedIds) => {
      const current = dataRef.current;
      if (!current) return;
      const parts = partitionEditorSelection(ids);
      const selectedClipIds = new Set(parts.clips);
      const clipIdsToDelete = current.clips
        .filter((clip) => selectedClipIds.has(clip.id))
        .map((clip) => clip.id);
      const placementIds = current.asset_placements
        .filter((placement) => parts.placements.includes(placement.id))
        .map((placement) => placement.id);
      const captionIds = new Set(parts.captions);
      const hookClipIds = current.clips
        .filter((clip) => parts.hooks.includes(clip.id) && !selectedClipIds.has(clip.id))
        .map((clip) => clip.id);
      if (
        clipIdsToDelete.length === 0 &&
        placementIds.length === 0 &&
        captionIds.size === 0 &&
        hookClipIds.length === 0
      ) {
        setSelectedIds(new Set());
        return;
      }
      await commitEditorCommand("Delete", async () => {
        if (captionIds.size > 0) {
          await api.updateCaptionCues(
            projectId,
            current.caption_cues.filter((cue) => cue.id === null || !captionIds.has(cue.id))
          );
        }
        for (const placementId of placementIds) {
          await api.deleteAssetPlacement(projectId, placementId);
        }
        for (const clipId of clipIdsToDelete) {
          await api.deleteClip(clipId);
        }
        for (const clipId of hookClipIds) {
          await api.updateClip(clipId, { hook_text: "", hook_enabled: false });
        }
      })
    },
    [commitEditorCommand, projectId, selectedIds]
  );

  const pasteSelection = useCallback(
    async (duplicate = false) => {
      const clipboard = clipboardRef.current;
      const current = dataRef.current;
      if (!clipboard || !current) return;
      if (
        clipboard.clips.length === 0 &&
        clipboard.captions.length === 0 &&
        clipboard.placements.length === 0 &&
        clipboard.hooks.length === 0
      ) return;

      await commitEditorCommand(duplicate ? "Duplicate" : "Paste", async () => {
        const nextSelection: string[] = [];
        const shiftedCaptions: CaptionCue[] = [];
        for (const clip of clipboard.clips) {
          const itemDuration = clip.end_time - clip.start_time;
          const requestedStart = duplicate ? clip.start_time + 0.5 : currentTime;
          const start = insertionTime(current.project.duration, itemDuration, requestedStart);
          const delta = start - clip.start_time;
          const end = start + itemDuration;
          const created = await api.createClip(projectId, {
            title: `${clip.title} copy`,
            start_time: start,
            end_time: end,
            hook_text: clip.hook_text,
            caption_template_id: clip.caption_template_id,
          });
          const copy: ClipModel = {
            ...clip,
            id: created.id,
            project_id: projectId,
            layer_index: created.layer_index,
            title: `${clip.title} copy`,
            start_time: start,
            end_time: end,
            segments: clip.segments.map((segment) => ({
              start: segment.start + delta,
              end: segment.end + delta,
            })),
            hook_start_time: clip.hook_start_time === undefined
              ? undefined
              : clip.hook_start_time + delta,
            hook_end_time: clip.hook_end_time === undefined
              ? undefined
              : clip.hook_end_time + delta,
            export_path: null,
            export_url: null,
          };
          await api.updateClip(created.id, clipUpdatePayload(copy));
          nextSelection.push(`clip:${created.id}`);
        }

        const assetIds = new Set(current.assets.map((asset) => asset.id));
        for (const placement of clipboard.placements) {
          if (!assetIds.has(placement.asset_id)) {
            throw new Error(`${placement.filename} is no longer available in this project.`);
          }
          const asset = current.assets.find((item) => item.id === placement.asset_id);
          if (!asset) throw new Error(`${placement.filename} is no longer available in this project.`);
          const itemDuration = placement.end_time - placement.start_time;
          const requestedStart = duplicate ? placement.start_time + 0.5 : currentTime;
          const start = insertionTime(current.project.duration, itemDuration, requestedStart);
          const endTime = start + itemDuration;
          const trackId = nextAvailablePlacementTrack(
            placement.track_id ?? 0,
            asset.asset_type,
            current.asset_placements.map((item) => ({
              asset_type: item.asset_type,
              track_id: item.track_id,
              start_time: item.start_time,
              end_time: item.end_time,
            })),
            start,
            endTime
          );
          const created = await api.createAssetPlacement(projectId, {
            asset_id: placement.asset_id,
            start_time: start,
            end_time: endTime,
            asset_start_time: placement.asset_start_time,
            volume: placement.volume,
            canvas_x: placement.canvas_x,
            canvas_y: placement.canvas_y,
            canvas_width: placement.canvas_width,
            canvas_height: placement.canvas_height,
            opacity: placement.opacity,
            track_id: trackId,
          });
          if (!placement.enabled) {
            await api.updateAssetPlacement(projectId, created.id, { enabled: false });
          }
          nextSelection.push(`placement:${created.id}`);
        }

        if (clipboard.captions.length > 0) {
          shiftedCaptions.push(
            ...pasteCaptionGroup(
              clipboard.captions,
              current.project.duration,
              currentTime,
              duplicate
            )
          );
        }

        for (const sourceHook of clipboard.hooks) {
          const targetClip =
            current.clips.find((clip) => clip.id === activeClipId) ?? current.clips[0];
          if (!targetClip) throw new Error("Select a clip before pasting hook text.");
          const hookDuration = Math.max(0.5, sourceHook.hook_duration);
          const start = insertionTime(current.project.duration, hookDuration, currentTime);
          const end = Math.min(current.project.duration, start + hookDuration);
          await api.updateClip(targetClip.id, {
            hook_text: sourceHook.hook_text,
            hook_enabled: sourceHook.hook_enabled,
            hook_visible: sourceHook.hook_visible,
            hook_duration: end - start,
            hook_start_time: start,
            hook_end_time: end,
            hook_track_id: sourceHook.hook_track_id,
            hook_canvas_x: sourceHook.hook_canvas_x,
            hook_canvas_y: sourceHook.hook_canvas_y,
            hook_canvas_width: sourceHook.hook_canvas_width,
            hook_canvas_height: sourceHook.hook_canvas_height,
            hook_rotation: sourceHook.hook_rotation,
          });
          nextSelection.push(`hook:${targetClip.id}`);
        }

        if (shiftedCaptions.length > 0) {
          const saved = await api.updateCaptionCues(projectId, [
            ...current.caption_cues,
            ...shiftedCaptions,
          ]);
          saved.slice(current.caption_cues.length).forEach((cue) => {
            if (cue.id !== null) nextSelection.push(`caption:${cue.id}`);
          });
        }
        return nextSelection;
      });
    },
    [activeClipId, commitEditorCommand, currentTime, projectId]
  );

  const duplicateSelection = useCallback(() => {
    copySelection(selectedIds, true);
    void preserveClipboard(() => pasteSelection(true));
  }, [copySelection, pasteSelection, preserveClipboard, selectedIds]);

  const cutSelection = useCallback(() => {
    copySelection();
    void deleteSelection();
  }, [copySelection, deleteSelection]);

  const { run: runEditorCommand } = useEditorCommands({
    copy: () => copySelection(),
    cut: cutSelection,
    paste: () => void pasteSelection(),
    duplicate: duplicateSelection,
    delete: () => void deleteSelection(),
    undo: undoEdit,
    redo: redoEdit,
    "select-all": () => setSelectedIds(new Set(selectableIds())),
    "clear-selection": () => setSelectedIds(new Set()),
  });

  const openContextMenu = useCallback(
    (event: React.MouseEvent, selectionId?: string | null) => {
      event.preventDefault();
      const ids = contextMenuSelection(selectedIds, selectionId ?? null);
      if (selectedIds.size === 0 && selectionId) setSelectedIds(ids);
      setContextMenu({ x: event.clientX, y: event.clientY, selectionIds: [...ids] });
    },
    [selectedIds]
  );

  const commitClipPatch = useCallback((
    clipId: string,
    patch: Partial<ClipModel>,
    debounceMs = 280,
    beforeOverride?: EditorSnapshot
  ) => {
    const currentData = dataRef.current;
    const before = beforeOverride ?? patchBeforeRef.current[clipId] ??
      (currentData ? snapshotEditor(currentData) : null);
    if (!before) return;
    const currentClip = currentData?.clips.find((clip) => clip.id === clipId);
    if (currentClip && !clipPatchChangesClip(currentClip, patch)) {
      delete patchBeforeRef.current[clipId];
      delete patchHistorySequenceRef.current[clipId];
      delete patchTimersRef.current[clipId];
      return;
    }
    patchBeforeRef.current[clipId] = before;
    patchHistorySequenceRef.current[clipId] ??= beginEdit();
    const revision = (patchRevisionRef.current[clipId] ?? 0) + 1;
    patchRevisionRef.current[clipId] = revision;
    const saveSequence = (clipSaveSequenceRef.current[clipId] ?? 0) + 1;
    clipSaveSequenceRef.current[clipId] = saveSequence;
    pendingClipPatchRef.current[clipId] = {
      ...pendingClipPatchRef.current[clipId],
      ...patch,
    };
    if (currentData) {
      const optimistic = {
        ...currentData,
        clips: currentData.clips.map((clip) =>
          clip.id === clipId ? { ...clip, ...patch } : clip
        ),
      };
      dataRef.current = optimistic;
      setData(optimistic);
    }

    if (patchTimersRef.current[clipId]) {
      clearTimeout(patchTimersRef.current[clipId]);
    }
    setSavingLabel("Saving...");
    patchTimersRef.current[clipId] = setTimeout(async () => {
      delete patchTimersRef.current[clipId];
      const savePatch = pendingClipPatchRef.current[clipId] ?? patch;
      delete pendingClipPatchRef.current[clipId];
      try {
        const updated = await serializeByKey(
          clipSaveQueuesRef.current,
          clipId,
          () => api.updateClip(clipId, savePatch)
        );
        if (clipSaveSequenceRef.current[clipId] === saveSequence) {
          const latestData = dataRef.current;
          if (latestData) {
            const nextData = {
              ...latestData,
              clips: latestData.clips.map((clip) =>
                clip.id === clipId ? updated : clip
              ),
            };
            dataRef.current = nextData;
            setData(nextData);
          }
        }
        if (patchRevisionRef.current[clipId] !== revision) return;
        setSavingLabel("Saved");
        setTimeout(() => setSavingLabel((s) => (s === "Saved" ? null : s)), 1500);
        const nextTimer = patchTimersRef.current[clipId];
        if (nextTimer) return;
        const editSequence = patchHistorySequenceRef.current[clipId];
        const editBefore = patchBeforeRef.current[clipId];
        if (editSequence !== undefined && editBefore) {
          const after = {
            ...editBefore,
            clips: editBefore.clips.map((clip) =>
              clip.id === clipId ? updated : clip
            ),
          };
          recordEdit(editSequence, editBefore, after);
        }
        delete patchBeforeRef.current[clipId];
        delete patchHistorySequenceRef.current[clipId];
      } catch (e) {
        if (patchRevisionRef.current[clipId] === revision) {
          const editSequence = patchHistorySequenceRef.current[clipId];
          if (editSequence !== undefined) cancelEdit(editSequence);
          delete patchBeforeRef.current[clipId];
          delete patchHistorySequenceRef.current[clipId];
          delete pendingClipPatchRef.current[clipId];
        }
        setSavingLabel(e instanceof Error ? e.message : "Save failed");
      }
    }, debounceMs);
  }, [beginEdit, cancelEdit, recordEdit]);

  const handleWorkAreaChange = (clipId: string, start: number, end: number, commit: boolean) => {
    const segments = [{ start, end }];
    if (!clipDragBeforeRef.current[clipId] && dataRef.current) {
      clipDragBeforeRef.current[clipId] = snapshotEditor(dataRef.current);
    }
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        clips: prev.clips.map((c) =>
          c.id === clipId ? { ...c, start_time: start, end_time: end, segments } : c
        ),
      };
    });
    if (commit) {
      const before = clipDragBeforeRef.current[clipId];
      delete clipDragBeforeRef.current[clipId];
      commitClipPatch(clipId, { start_time: start, end_time: end, segments }, 120, before);
    }
  };

  const handleCaptionCuesChange = useCallback(
    (captionCues: CaptionCue[]) => {
      const currentData = dataRef.current;
      if (!currentData) return;
      if (!captionEditBeforeRef.current) {
        captionEditBeforeRef.current = snapshotEditor(currentData);
      }
      captionEditSequenceRef.current ??= beginEdit();
      const changedIds = new Set(
        currentData.caption_cues
          .filter((cue): cue is CaptionCue & { id: number } => cue.id !== null)
          .filter((oldCue) => {
            const updated = captionCues.find((cue) => cue.id === oldCue.id);
            return !updated || updated.text !== oldCue.text;
          })
          .map((cue) => cue.id)
      );
      const optimistic = {
        ...currentData,
        caption_cues: captionCues,
        clips:
          changedIds.size === 0
            ? currentData.clips
            : currentData.clips.map((clip) => {
                const wordTexts = { ...clip.caption_overrides.word_texts };
                for (const id of changedIds) delete wordTexts[String(id)];
                return {
                  ...clip,
                  caption_overrides: {
                    ...clip.caption_overrides,
                    word_texts: wordTexts,
                    hidden_word_ids: clip.caption_overrides.hidden_word_ids.filter(
                      (id) => !changedIds.has(id)
                    ),
                  },
                };
              }),
      };
      dataRef.current = optimistic;
      setData(optimistic);
      if (captionSaveTimerRef.current) clearTimeout(captionSaveTimerRef.current);
      if (
        captionCues.some(
          (cue) =>
            !cue.text.trim() ||
            !Number.isFinite(cue.start) ||
            !Number.isFinite(cue.end) ||
            cue.start < 0 ||
            cue.end <= cue.start ||
            cue.end > currentData.project.duration
        )
      ) {
        if (captionEditSequenceRef.current !== null) {
          cancelEdit(captionEditSequenceRef.current);
          captionEditSequenceRef.current = null;
          captionEditBeforeRef.current = null;
        }
        setSavingLabel("Caption cue needs text and valid source timing");
        return;
      }
      setSavingLabel("Saving captions...");
      captionSaveTimerRef.current = setTimeout(async () => {
        const editSequence = captionEditSequenceRef.current;
        captionSaveTimerRef.current = null;
        try {
          const savedCues = await api.updateCaptionCues(projectId, captionCues);
          const latestData = dataRef.current;
          const nextData = latestData
            ? { ...latestData, caption_cues: savedCues }
            : null;
          if (nextData) {
            dataRef.current = nextData;
            setData(nextData);
          }
          const before = captionEditBeforeRef.current;
          if (before && editSequence !== null && nextData) {
            const after = snapshotEditor(nextData);
            after.caption_cues = savedCues.map((cue) => ({ ...cue }));
            recordEdit(editSequence, before, after);
          }
          captionEditBeforeRef.current = null;
          captionEditSequenceRef.current = null;
          setSavingLabel("Captions saved");
          setTimeout(
            () => setSavingLabel((value) => value === "Captions saved" ? null : value),
            1500
          );
        } catch (e) {
          if (editSequence !== null) cancelEdit(editSequence);
          captionEditBeforeRef.current = null;
          captionEditSequenceRef.current = null;
          setSavingLabel(e instanceof Error ? e.message : "Could not save captions.");
        }
      }, 350);
    },
    [beginEdit, cancelEdit, projectId, recordEdit]
  );

  const handleTogglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (activeClip && (v.currentTime < activeClip.start_time || v.currentTime >= activeClip.end_time)) {
        v.currentTime = activeClip.start_time;
      }
      setIsPlaying(true);
      void v.play().catch(() => setIsPlaying(false));
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  useEditorShortcuts({
    modalOpen: outputSettingsOpen || exportModalOpen,
    contextMenuOpen: contextMenu !== null,
    closeContextMenu: () => setContextMenu(null),
    clearSelection: () => setSelectedIds(new Set()),
    deleteSelection: () => void deleteSelection(),
    undo: undoEdit,
    redo: redoEdit,
    copy: copySelection,
    cut: cutSelection,
    paste: () => void pasteSelection(),
    duplicate: duplicateSelection,
    selectAll: () => setSelectedIds(new Set(selectableIds())),
    selectedIdsCount: selectedIds.size,
    videoRef,
    setIsPlaying,
    activeClipStart: activeClip?.start_time,
    activeClipEnd: activeClip?.end_time,
  });

  const handleAddManualClip = async () => {
    const currentData = dataRef.current;
    if (!currentData) return;
    const before = snapshotEditor(currentData);
    const editSequence = beginEdit();
    const dur = Math.max(10, videoDuration || currentData.project.duration || 60);
    const start = Math.min(Math.max(0, currentTime), Math.max(0, dur - 10));
    const end = Math.min(dur, start + 30);
    try {
      const created = await api.createClip(projectId, {
        title: `Clip Layer ${currentData.clips.length + 1}`,
        start_time: Number(start.toFixed(2)),
        end_time: Number(end.toFixed(2)),
      });
      const latestData = dataRef.current ?? currentData;
      const updated = {
        ...latestData,
        clips: [...latestData.clips.filter((clip) => clip.id !== created.id), created],
      };
      dataRef.current = updated;
      setData(updated);
      recordEdit(editSequence, before, snapshotEditor(updated));
      setActiveClipId(created.id);
      seekTo(created.start_time);
    } catch (e) {
      cancelEdit(editSequence);
      setError(e instanceof Error ? e.message : "Could not add a clip.");
    }
  };

  const handleDeleteClip = async (clip: ClipModel) => {
    const currentData = dataRef.current;
    if (!currentData) return;
    const before = snapshotEditor(currentData);
    const editSequence = beginEdit();
    try {
      await api.deleteClip(clip.id);
      const latestData = dataRef.current ?? currentData;
      const updated = {
        ...latestData,
        clips: latestData.clips.filter((item) => item.id !== clip.id),
      };
      const nextClips = updated.clips;
      dataRef.current = updated;
      setData(updated);
      recordEdit(editSequence, before, snapshotEditor(updated));
      if (activeClipId === clip.id) {
        setActiveClipId(nextClips[0]?.id ?? null);
      }
    } catch (e) {
      cancelEdit(editSequence);
      setError(e instanceof Error ? e.message : "Could not delete the clip.");
    }
  };

  const handleSplitClip = async () => {
    if (!activeClip || !data) return;
    const currentData = dataRef.current ?? data;
    const before = snapshotEditor(currentData);
    const editSequence = beginEdit();
    try {
      const split = await api.splitClip(activeClip.id, currentTime);
      const latestData = dataRef.current ?? currentData;
      const nextClips = latestData.clips
        .filter((clip) => clip.id !== split.right.id)
        .map((clip) => (clip.id === split.left.id ? split.left : clip))
        .concat(split.right)
        .sort((a, b) => a.layer_index - b.layer_index);
      const updated = { ...latestData, clips: nextClips };
      dataRef.current = updated;
      setData(updated);
      setActiveClipId(split.right.id);
      recordEdit(editSequence, before, snapshotEditor(updated));
      setSavingLabel("Clip split");
    } catch (e) {
      cancelEdit(editSequence);
      setSavingLabel(e instanceof Error ? e.message : "Could not split the clip.");
    }
  };

  const handleExport = async (clipIds?: string[]) => {
    try {
      const { job } = await api.exportClips(projectId, clipIds);
      setExportJob(job);
      setExportModalOpen(true);
      exportUnsubRef.current?.();
      exportUnsubRef.current = subscribeJobEvents(job.id, (updated) => {
        setExportJob(updated);
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start export");
    }
  };

  const saveOutputDimensions = async () => {
    const dimensionError = getOutputDimensionError(outputWidthDraft, outputHeightDraft);
    if (dimensionError) {
      setSavingLabel(dimensionError);
      return;
    }
    try {
      setSavingLabel("Saving output dimensions...");
      await api.updateOutputDimensions(
        projectId,
        outputWidthDraft,
        outputHeightDraft
      );
      const withAnalysis = await api.updateAnalysisSettings(
        projectId,
        "transcript",
        frameIntervalDraft,
        frameMaxDraft
      );
      setData((prev) => (prev ? { ...prev, project: withAnalysis } : prev));
      setSavingLabel("Output dimensions saved");
      setTimeout(() => setSavingLabel((value) => value === "Output dimensions saved" ? null : value), 1800);
    } catch (e) {
      setSavingLabel(e instanceof Error ? e.message : "Could not save output dimensions.");
    }
  };

  const handleReanalyze = async () => {
    if (!data) return;
    try {
      const p = data.project;
      const res = await api.reanalyzeProject(projectId, {
        prompt: p.prompt,
        provider: p.provider,
        model: p.model,
        mode: p.mode,
        min_duration: p.min_duration,
        max_duration: p.max_duration,
        max_clips: p.max_clips,
        overlap_threshold: p.overlap_threshold,
      });
      onStartReanalyze(p.title, res.job.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to re-analyze");
    }
  };

  const handleProposalAction = async (
    action: "apply" | "discard" | "undo",
    proposalId: string
  ) => {
    if (
      action === "apply" &&
      !window.confirm(
        "Applying this AI proposal replaces the current clip set. Existing editor undo history will be cleared. Continue?"
      )
    ) return;
    if (
      action === "undo" &&
      !window.confirm(
        "Undoing this AI proposal replaces the clip set. Existing editor undo history will be cleared. Continue?"
      )
    ) return;
    setBusyProposalId(proposalId);
    setProposalMessage(null);
    try {
      const result =
        action === "apply"
          ? await api.applyProposal(projectId, proposalId)
          : action === "discard"
            ? await api.discardProposal(projectId, proposalId)
            : await api.undoProposal(projectId, proposalId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              clips: result.clips,
              ai_proposals: prev.ai_proposals.map((proposal) =>
                proposal.id === result.proposal.id ? result.proposal : proposal
              ),
            }
          : prev
      );
      if (action === "apply" || action === "undo") {
        const latest = dataRef.current
          ? {
              ...dataRef.current,
              clips: result.clips,
              ai_proposals: dataRef.current.ai_proposals.map((proposal) =>
                proposal.id === result.proposal.id ? result.proposal : proposal
              ),
            }
          : null;
        if (latest) {
          dataRef.current = latest;
          setData(latest);
          resetHistory(snapshotEditor(latest));
        }
      }
      setActiveClipId((current) =>
        result.clips.some((clip) => clip.id === current)
          ? current
          : result.clips[0]?.id ?? null
      );
    } catch (e) {
      setProposalMessage(e instanceof Error ? e.message : "Could not update the AI proposal.");
    } finally {
      setBusyProposalId(null);
    }
  };

  const handleAssetUpload = async (files: File[]) => {
    setAssetBusy(true);
    setAssetMessage(null);
    try {
      const uploaded = await api.uploadProjectAssets(projectId, files);
      setData((prev) => (prev ? { ...prev, assets: [...prev.assets, ...uploaded] } : prev));
    } catch (e) {
      setAssetMessage(e instanceof Error ? e.message : "Could not upload assets.");
    } finally {
      setAssetBusy(false);
    }
  };

  const handleAssetDescription = async (assetId: string, description: string) => {
    try {
      const updated = await api.updateProjectAsset(projectId, assetId, description);
      setData((prev) =>
        prev
          ? { ...prev, assets: prev.assets.map((asset) => asset.id === assetId ? updated : asset) }
          : prev
      );
    } catch (e) {
      setAssetMessage(e instanceof Error ? e.message : "Could not update the asset description.");
    }
  };

  const handleAssetDelete = async (asset: ProjectAssetModel) => {
    if (
      !window.confirm(
        `Delete ${asset.filename} and its timeline placements? This also clears existing editor undo history because old snapshots would reference the deleted asset.`
      )
    ) return;
    try {
      await api.deleteProjectAsset(projectId, asset.id);
      const updated = dataRef.current
        ? {
            ...dataRef.current,
            assets: dataRef.current.assets.filter((item) => item.id !== asset.id),
            asset_placements: dataRef.current.asset_placements.filter(
              (placement) => placement.asset_id !== asset.id
            ),
          }
        : null;
      if (updated) {
        dataRef.current = updated;
        setData(updated);
        resetHistory(snapshotEditor(updated));
      }
    } catch (e) {
      setAssetMessage(e instanceof Error ? e.message : "Could not delete the asset.");
    }
  };

  const handlePlaceAssetAt = async (
    asset: ProjectAssetModel,
    requestedStart: number,
    point?: { x: number; y: number },
    requestedTrackId?: number
  ) => {
    const currentData = dataRef.current;
    if (!currentData) return;
    if (point && asset.asset_type === "audio") {
      setAssetMessage("Audio assets must be dropped on the timeline.");
      return;
    }
    const start = Math.max(0, Math.min(requestedStart, currentData.project.duration));
    const remaining = currentData.project.duration - start;
    const requestedDuration = asset.asset_type === "image" ? 5 : asset.duration;
    const end = start + Math.min(requestedDuration, remaining);
    if (end <= start) {
      setAssetMessage("There is no remaining source timeline at the current playhead.");
      return;
    }
    const width = 0.3;
    const height = 0.3;
    const canvasX = point ? Math.max(0, Math.min(1 - width, point.x - width / 2)) : 0.35;
    const canvasY = point ? Math.max(0, Math.min(1 - height, point.y - height / 2)) : 0.35;
    const before = snapshotEditor(currentData);
    const editSequence = beginEdit();
    try {
      const placement = await api.createAssetPlacement(projectId, {
        asset_id: asset.id,
        start_time: Number(start.toFixed(2)),
        end_time: Number(end.toFixed(2)),
        asset_start_time: 0,
        volume: 1,
        canvas_x: canvasX,
        canvas_y: canvasY,
        canvas_width: width,
        canvas_height: height,
        opacity: 1,
        track_id: requestedTrackId ?? 0,
      });
      const latestData = dataRef.current ?? currentData;
      const updated = addAssetPlacement(latestData, placement);
      dataRef.current = updated;
      setData(updated);
      recordEdit(editSequence, before, {
        ...before,
        asset_placements: [
          ...before.asset_placements.filter((item) => item.id !== placement.id),
          placement,
        ],
      });
      setSelectedIds(new Set([`placement:${placement.id}`]));
      setAssetMessage(
        requestedTrackId !== undefined && placement.track_id !== requestedTrackId
          ? `That track was occupied; the asset was placed on track ${(placement.track_id ?? 0) + 1}.`
          : null
      );
    } catch (e) {
      cancelEdit(editSequence);
      setAssetMessage(e instanceof Error ? e.message : "Could not place the asset.");
    }
  };

  const handlePlaceAsset = (asset: ProjectAssetModel) =>
    void handlePlaceAssetAt(asset, currentTime);

  const handleTimelineAssetDrop = (assetId: string, time: number, trackId?: number) => {
    const asset = dataRef.current?.assets.find((item) => item.id === assetId);
    if (!asset) {
      setAssetMessage("The dragged asset is no longer in this project.");
      return;
    }
    void handlePlaceAssetAt(asset, time, undefined, trackId);
  };

  const handleCanvasAssetDrop = (assetId: string, x: number, y: number) => {
    const asset = dataRef.current?.assets.find((item) => item.id === assetId);
    if (!asset) {
      setAssetMessage("The dragged asset is no longer in this project.");
      return;
    }
    void handlePlaceAssetAt(asset, currentTime, { x, y });
  };

  const handlePlacementUpdate = async (
    placementId: string,
    patch: Partial<Pick<AssetPlacementModel, "start_time" | "end_time" | "asset_start_time" | "volume" | "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height" | "opacity" | "enabled" | "track_id">>
  ) => {
    const currentData = dataRef.current;
    const before = currentData ? snapshotEditor(currentData) : null;
    if (!before) return;
    const editSequence = beginEdit();
    const sequence = (placementSaveSequenceRef.current[placementId] ?? 0) + 1;
    placementSaveSequenceRef.current[placementId] = sequence;
    try {
      const updated = await serializeByKey(
        placementSaveQueuesRef.current,
        placementId,
        () => api.updateAssetPlacement(projectId, placementId, patch)
      );
      if (sequence !== placementSaveSequenceRef.current[placementId]) {
        cancelEdit(editSequence);
        return;
      }
      const latestData = dataRef.current;
      if (latestData) {
        const nextData = {
          ...latestData,
          asset_placements: latestData.asset_placements.map((item) =>
            item.id === placementId ? updated : item
          ),
        };
        dataRef.current = nextData;
        setData(nextData);
        recordEdit(editSequence, before, {
          ...before,
          asset_placements: before.asset_placements.map((item) =>
            item.id === placementId ? updated : item
          ),
        });
      } else {
        cancelEdit(editSequence);
      }
      setAssetMessage(null);
    } catch (e) {
      cancelEdit(editSequence);
      if (sequence !== placementSaveSequenceRef.current[placementId]) throw e;
      setAssetMessage(e instanceof Error ? e.message : "Could not update the placement.");
      setSavingLabel(e instanceof Error ? e.message : "Could not update the placement.");
      throw e;
    }
  };

  const handlePlacementDelete = async (placementId: string) => {
    const currentData = dataRef.current;
    const before = currentData ? snapshotEditor(currentData) : null;
    if (!currentData || !before) return;
    const editSequence = beginEdit();
    placementSaveSequenceRef.current[placementId] =
      (placementSaveSequenceRef.current[placementId] ?? 0) + 1;
    try {
      await serializeByKey(
        placementSaveQueuesRef.current,
        placementId,
        () => api.deleteAssetPlacement(projectId, placementId)
      );
      const latestData = dataRef.current ?? currentData;
      const updated = removeAssetPlacement(latestData, placementId);
      dataRef.current = updated;
      setData(updated);
      recordEdit(editSequence, before, {
        ...before,
        asset_placements: before.asset_placements.filter((item) => item.id !== placementId),
      });
    } catch (e) {
      cancelEdit(editSequence);
      setAssetMessage(e instanceof Error ? e.message : "Could not remove the placement.");
    }
  };

  const handleCanvasHookUpdate = async (patch: Partial<ClipModel>) => {
    if (!activeClip) return;
    const clipId = activeClip.id;
    const currentData = dataRef.current;
    const before = currentData ? snapshotEditor(currentData) : null;
    if (!before) return;
    const editSequence = beginEdit();
    const sequence = (clipSaveSequenceRef.current[clipId] ?? 0) + 1;
    clipSaveSequenceRef.current[clipId] = sequence;
    try {
      setSavingLabel("Saving hook transform...");
      const updated = await serializeByKey(
        clipSaveQueuesRef.current,
        clipId,
        () => api.updateClip(clipId, patch)
      );
      if (sequence !== clipSaveSequenceRef.current[clipId]) {
        cancelEdit(editSequence);
        return;
      }
      const latestData = dataRef.current;
      if (latestData) {
        const nextData = {
          ...latestData,
          clips: latestData.clips.map((clip) => (clip.id === clipId ? updated : clip)),
        };
        dataRef.current = nextData;
        setData(nextData);
        recordEdit(editSequence, before, {
          ...before,
          clips: before.clips.map((clip) =>
            clip.id === clipId ? updated : clip
          ),
        });
      } else {
        cancelEdit(editSequence);
      }
      setSavingLabel("Hook transform saved");
      setTimeout(
        () => setSavingLabel((value) => value === "Hook transform saved" ? null : value),
        1500
      );
    } catch (e) {
      cancelEdit(editSequence);
      if (sequence !== clipSaveSequenceRef.current[clipId]) throw e;
      setSavingLabel(e instanceof Error ? e.message : "Could not save hook transform.");
      throw e;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center text-zinc-400 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
        Loading editor...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center gap-4 text-zinc-300 p-6">
        <p className="text-sm text-rose-300">{error || "Project not found."}</p>
        <button
          onClick={onBack}
          className="rounded-xl bg-zinc-800 hover:bg-zinc-700 px-4 py-2 text-sm text-white"
        >
          Back to Home
        </button>
      </div>
    );
  }

  const { project, clips } = data;
  const effectiveDuration = Math.max(videoDuration, project.duration, 1);
  const latestResult = data.latest_job?.result;
  const shortfallNotice =
    latestResult?.shortfall_reason && latestResult.requested_clip_count !== undefined
      ? `Generated ${latestResult.achieved_clip_count ?? 0} of ${latestResult.requested_clip_count} requested clip(s). ${latestResult.shortfall_reason}`
      : null;
  const canPaste = clipboardVersion > 0 && clipboardRef.current !== null;
  const contextSelection = contextMenu?.selectionIds ?? [];
  const contextParts = partitionEditorSelection(contextSelection);
  const contextHasSelection = contextSelection.length > 0;
  const contextHasVisualPlacement = contextParts.placements.some((id) =>
    data.asset_placements.some((placement) =>
      placement.id === id && placement.asset_type !== "audio"
    )
  );
  const contextCaption = data.caption_cues.find((cue) => cue.id === contextParts.captions[0]);
  const captionNextCue = (id: number | undefined) => {
    if (id === undefined) return undefined;
    const cue = data.caption_cues.find((item) => item.id === id);
    if (!cue) return undefined;
    return data.caption_cues
      .filter((item) => item.track_id === cue.track_id && item.start >= cue.start)
      .sort((a, b) => a.start - b.start)
      .find((item) => item.id !== cue.id);
  };
  const canSplitCaption = (id: number | undefined) => {
    const cue = data.caption_cues.find((item) => item.id === id);
    return Boolean(cue && currentTime > cue.start + 0.05 && currentTime < cue.end - 0.05 && cue.text.trim().split(/\s+/).length > 1);
  };
  const runContextCommand = (command: string) => {
    const ids = contextMenu?.selectionIds ?? [];
    setContextMenu(null);
    if (command === "copy") runEditorCommand("copy");
    else if (command === "cut") {
      copySelection(ids);
      void deleteSelection(ids);
    } else if (command === "paste") void pasteSelection();
    else if (command === "duplicate") {
      copySelection(ids, true);
      void pasteSelection(true);
    } else if (command === "delete") void deleteSelection(ids);
    else if (command === "select-all") setSelectedIds(new Set(selectableIds()));
    else if (command === "clear") setSelectedIds(new Set());
    else if (command === "split") {
      if (canSplitAtPlayhead) void handleSplitClip();
    } else if (command === "trim-to-playhead") {
      const clipId = contextParts.clips[0];
      const clip = clipId ? data.clips.find((item) => item.id === clipId) : null;
      if (clip && currentTime > clip.start_time && currentTime < clip.end_time) {
        commitClipPatch(
          clip.id,
          { start_time: clip.start_time, end_time: currentTime, segments: [{ start: clip.start_time, end: currentTime }] },
          120
        );
      }
    } else if (command === "mute") {
      const clip = data.clips.find((item) => item.id === contextParts.clips[0]);
      if (clip) commitClipPatch(clip.id, { muted: !clip.muted }, 60);
    } else if (command === "split-caption" && contextCaption && canSplitCaption(contextCaption.id ?? undefined)) {
      const words = contextCaption.text.trim().split(/\s+/);
      const ratio = (currentTime - contextCaption.start) / (contextCaption.end - contextCaption.start);
      const splitIndex = Math.max(1, Math.min(words.length - 1, Math.round(words.length * ratio)));
      const cues = data.caption_cues.filter((cue) => cue.id !== contextCaption.id);
      cues.push(
        { ...contextCaption, id: null, end: currentTime, text: words.slice(0, splitIndex).join(" ") },
        { ...contextCaption, id: null, start: currentTime, text: words.slice(splitIndex).join(" ") }
      );
      void commitEditorCommand("Split caption", async () => {
        const saved = await api.updateCaptionCues(projectId, cues);
        setData((prev) => prev ? { ...prev, caption_cues: saved } : prev);
        return saved.map((cue) => `caption:${cue.id}`);
      });
    } else if (command === "merge-caption" && contextCaption) {
      const next = captionNextCue(contextCaption.id ?? undefined);
      if (!next) return;
      const cues = data.caption_cues
        .filter((cue) => cue.id !== next.id)
        .map((cue) => cue.id === contextCaption.id ? { ...cue, end: next.end, text: `${cue.text.trim()} ${next.text.trim()}` } : cue);
      void commitEditorCommand("Merge captions", async () => {
        const saved = await api.updateCaptionCues(projectId, cues);
        setData((prev) => prev ? { ...prev, caption_cues: saved } : prev);
        return [`caption:${contextCaption.id}`, `caption:${next.id}`];
      });
    } else if (command === "bring-forward" || command === "send-backward") {
      const placements = data.asset_placements.filter(
        (placement) => contextParts.placements.includes(placement.id)
      );
      if (placements.length > 0) {
        void commitEditorCommand(
          command === "bring-forward" ? "Bring forward" : "Send backward",
          async () => {
            for (const placement of placements) {
              await api.updateAssetPlacement(projectId, placement.id, {
                z_index: Math.max(
                  0,
                  (placement.z_index ?? 0) +
                    (command === "bring-forward" ? 1 : -1)
                ),
              });
            }
            return placements.map((placement) => `placement:${placement.id}`);
          }
        );
      }
    }
    else if (command === "fit-canvas") {
      const placements = data.asset_placements.filter(
        (placement) =>
          contextParts.placements.includes(placement.id) &&
          placement.asset_type !== "audio"
      );
      if (placements.length > 0) {
        void commitEditorCommand("Fit to canvas", async () => {
          for (const placement of placements) {
            await api.updateAssetPlacement(projectId, placement.id, {
              canvas_x: 0.1,
              canvas_y: 0.1,
              canvas_width: 0.8,
              canvas_height: 0.8,
            });
          }
          return placements.map((placement) => `placement:${placement.id}`);
        });
      }
    }
  };

  return (
    <div className="h-screen flex flex-col bg-[#09090b] text-zinc-100 overflow-hidden">
      {/* Top Studio Bar */}
      <header className="relative h-13 shrink-0 border-b border-zinc-800 bg-zinc-950 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-white transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Home
          </button>
          <div className="h-4 w-px bg-zinc-800" />
          <h1 className="text-sm font-semibold text-white truncate max-w-xs sm:max-w-md">
            {project.title}
          </h1>
          <span className="hidden md:inline rounded-md bg-zinc-900 border border-zinc-800 px-2 py-0.5 text-[10px] font-mono text-zinc-400">
            {project.provider} · {project.model}
          </span>
          {savingLabel && (
            <span className="text-[11px] text-zinc-500">{savingLabel}</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <button
              onClick={() => setOutputSettingsOpen((open) => !open)}
              className="rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200"
              title="Set exported video dimensions"
            >
              Output {project.output_width}x{project.output_height}
            </button>
            {outputSettingsOpen && (
              <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-xl border border-zinc-700 bg-zinc-950 p-3 shadow-2xl">
                <OutputDimensionsControl
                  width={outputWidthDraft}
                  height={outputHeightDraft}
                  onChange={(width, height) => {
                    setOutputWidthDraft(width);
                    setOutputHeightDraft(height);
                  }}
                />
                <label className="mt-3 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                  Analysis mode
                </label>
                <select
                  value={analysisModeDraft}
                  onChange={(event) =>
                    setAnalysisModeDraft(event.target.value as AnalysisMode)
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-2 text-xs text-zinc-200"
                >
                  <option value="transcript">Transcript</option>
                  <option value="visual" disabled>Visual (available after E5)</option>
                  <option value="combined" disabled>Combined (available after E5)</option>
                </select>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="text-[10px] text-zinc-500">
                    Frame interval (s)
                    <input
                      type="number"
                      min={0.25}
                      max={60}
                      step={0.25}
                      value={frameIntervalDraft}
                      onChange={(event) =>
                        setFrameIntervalDraft(
                          Math.max(0.25, Math.min(60, Number(event.target.value) || 0.25))
                        )
                      }
                      className="mt-1 w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-200"
                    />
                  </label>
                  <label className="text-[10px] text-zinc-500">
                    Max frames
                    <input
                      type="number"
                      min={1}
                      max={120}
                      step={1}
                      value={frameMaxDraft}
                      onChange={(event) =>
                        setFrameMaxDraft(
                          Math.max(1, Math.min(120, Number(event.target.value) || 1))
                        )
                      }
                      className="mt-1 w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-200"
                    />
                  </label>
                </div>
                <button
                  onClick={() => void saveOutputDimensions()}
                  className="mt-3 w-full rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  Save output and analysis settings
                </button>
              </div>
            )}
          </div>
          <button
            onClick={() => void handleReanalyze()}
            title="Re-run AI highlight selection using existing transcript"
            className="hidden sm:flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
            Re-run AI
          </button>
          <button
            type="button"
            onClick={() => void undoEdit()}
            disabled={
              historyBusy ||
              commandBusy ||
              hasPendingEditorHistoryEdits(historyRef.current) ||
              historyRef.current.past.length === 0
            }
            title="Undo last clip or caption edit (Ctrl/Cmd+Z)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void redoEdit()}
            disabled={
              historyBusy ||
              commandBusy ||
              hasPendingEditorHistoryEdits(historyRef.current) ||
              historyRef.current.future.length === 0
            }
            title="Redo edit (Ctrl/Cmd+Shift+Z or Ctrl+Y)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => copySelection()}
            disabled={commandBusy || selectedIds.size === 0}
            title="Copy selection (Ctrl/Cmd+C)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <ClipboardCopy className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => cutSelection()}
            disabled={commandBusy || selectedIds.size === 0}
            title="Cut selection (Ctrl/Cmd+X)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <Scissors className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void pasteSelection()}
            disabled={!canPaste || commandBusy}
            title="Paste at playhead (Ctrl/Cmd+V)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <ClipboardPaste className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={duplicateSelection}
            disabled={commandBusy || selectedIds.size === 0}
            title="Duplicate selection (Ctrl/Cmd+D)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <CopyPlus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void deleteSelection()}
            disabled={commandBusy || selectedIds.size === 0}
            title="Delete selection (Delete)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          {activeClip && (
            <button
              type="button"
              onClick={() => void handleSplitClip()}
              disabled={!canSplitAtPlayhead}
              title={
                canSplitAtPlayhead
                  ? "Split the active single-segment clip at the playhead"
                  : "Move the playhead inside the active single-segment clip to split"
              }
              className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
            >
              <ListChecks className="h-4 w-4" />
            </button>
          )}
          <button
            onClick={onOpenSettings}
            className="rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 p-1.5 text-zinc-400 hover:text-white transition"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
          {activeClip && (
            <button
              onClick={() => void handleExport([activeClip.id])}
              className="flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export Clip
            </button>
          )}
          {enabledCount > 1 && (
            <button
              onClick={() => void handleExport(undefined)}
              className="hidden lg:flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export All ({enabledCount})
            </button>
          )}
        </div>
      </header>

      {/* Main 3-Pane Studio */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[270px_1fr_340px] overflow-hidden">
        {/* Left: Multi-Clip Layers */}
        <ClipsPanel
          clips={clips}
          activeClipId={activeClip?.id ?? null}
          fallbackStatus={project.highlight_analysis_status}
          shortfallNotice={shortfallNotice}
          onSelect={handleSelectClip}
          onToggleEnabled={(clip) => commitClipPatch(clip.id, { enabled: !clip.enabled }, 50)}
          onDelete={(clip) => void handleDeleteClip(clip)}
          onAddManual={() => void handleAddManualClip()}
        />

        {/* Center: Live 9:16 Preview */}
        <main className="min-h-0 bg-[#0d0d11] flex items-center justify-center overflow-hidden">
          {project.video_url ? (
            <VideoPreview916
              videoRef={videoRef}
              videoUrl={project.video_url}
              clip={activeClip}
              clipIds={clipIds}
              words={words}
              outputWidth={project.output_width}
              outputHeight={project.output_height}
              captionsEnabled={project.captions_enabled}
              assetPlacements={data.asset_placements}
              currentTime={currentTime}
              isPlaying={isPlaying}
              muted={muted || Boolean(activeClip?.muted)}
              onTogglePlay={handleTogglePlay}
              onToggleMute={() => {
                if (activeClip?.muted) commitClipPatch(activeClip.id, { muted: false }, 60);
                else setMuted((m) => !m);
              }}
              onRestartClip={() => {
                if (activeClip) seekTo(activeClip.start_time);
              }}
              onTimeUpdate={setCurrentTime}
              onLoadedMetadata={(d) => {
                if (d > 0) setVideoDuration(d);
              }}
              onUpdatePlacement={handlePlacementUpdate}
              onUpdateClip={handleCanvasHookUpdate}
              onAssetDrop={handleCanvasAssetDrop}
              selectedIds={selectedIds}
              onSelectionChange={setSelectedIds}
              onContextMenu={openContextMenu}
            />
          ) : (
            <div className="text-sm text-zinc-500">Video source unavailable.</div>
          )}
        </main>

        {/* Right: Captions, Style & AI Proposal Tabs */}
        <aside className="flex flex-col h-full min-h-0 border-l border-zinc-800/80 bg-zinc-950/90 overflow-hidden">
          <div className="flex border-b border-zinc-800/80 shrink-0">
            <button
              onClick={() => setRightTab("captions")}
              className={`flex-1 flex items-center justify-center gap-1 py-2.5 text-[10px] font-semibold uppercase tracking-wider border-b-2 transition ${
                rightTab === "captions"
                  ? "border-violet-500 text-white bg-violet-500/5"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              Captions
            </button>
            <button
              onClick={() => setRightTab("style")}
              className={`flex-1 flex items-center justify-center gap-1 py-2.5 text-[10px] font-semibold uppercase tracking-wider border-b-2 transition ${
                rightTab === "style"
                  ? "border-cyan-500 text-white bg-cyan-500/5"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              Framing & Hook
            </button>
            <button
              onClick={() => setRightTab("proposals")}
              className={`flex-1 flex items-center justify-center gap-1 py-2.5 text-[10px] font-semibold uppercase tracking-wider border-b-2 transition ${
                rightTab === "proposals"
                  ? "border-amber-500 text-white bg-amber-500/5"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              AI edits
              {data.ai_proposals.some((proposal) => proposal.status === "pending") && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              )}
            </button>
            <button
              onClick={() => setRightTab("assets")}
              className={`flex-1 flex items-center justify-center gap-1 py-2.5 text-[10px] font-semibold uppercase tracking-wider border-b-2 transition ${
                rightTab === "assets"
                  ? "border-emerald-500 text-white bg-emerald-500/5"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              Assets
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
          {rightTab === "assets" ? (
            <AssetLibrary
              assets={data.assets}
              placements={data.asset_placements}
              currentTime={currentTime}
              duration={project.duration}
              busy={assetBusy}
              message={assetMessage}
              onUpload={(files) => void handleAssetUpload(files)}
              onUpdateDescription={(assetId, description) =>
                void handleAssetDescription(assetId, description)
              }
              onDeleteAsset={(asset) => void handleAssetDelete(asset)}
              onPlace={(asset) => void handlePlaceAsset(asset)}
              onUpdatePlacement={(placementId, patch) => {
                void handlePlacementUpdate(placementId, patch).catch(() => {});
              }}
              onDeletePlacement={(placementId) => void handlePlacementDelete(placementId)}
            />
          ) : rightTab === "proposals" ? (
              <AIProposalReview
                proposals={data.ai_proposals}
                busyProposalId={busyProposalId}
                message={proposalMessage}
                onApply={(proposalId) => void handleProposalAction("apply", proposalId)}
                onDiscard={(proposalId) => void handleProposalAction("discard", proposalId)}
                onUndo={(proposalId) => void handleProposalAction("undo", proposalId)}
              />
            ) : activeClip ? (
              rightTab === "captions" ? (
                <CaptionsTab
                  clip={activeClip}
                  cues={data.caption_cues}
                  duration={effectiveDuration}
                  currentTime={currentTime}
                  onCuesChange={handleCaptionCuesChange}
                  onSelectTemplate={(tplId) =>
                    commitClipPatch(activeClip.id, { caption_template_id: tplId }, 60)
                  }
                  onUpdateOverrides={(overrides: CaptionOverride) =>
                    commitClipPatch(activeClip.id, { caption_overrides: overrides }, 250)
                  }
                  onSeek={seekTo}
                />
              ) : (
                <StyleTab
                  clip={activeClip}
                  onPatch={(patch) => commitClipPatch(activeClip.id, patch, 200)}
                />
              )
            ) : (
              <div className="text-xs text-zinc-500 text-center py-8">
                Select or add a clip layer to edit captions and styling.
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Bottom: Multi-Layer Timeline + Work Area Bar */}
      <TimelineWorkArea
        clips={clips}
        captionCues={data.caption_cues}
        assetPlacements={data.asset_placements}
        activeClip={activeClip}
        duration={effectiveDuration}
        currentTime={currentTime}
        onSelectClip={handleSelectClip}
        onSeek={seekTo}
        onCaptionCuesChange={handleCaptionCuesChange}
        onWorkAreaStart={(clipId) => {
          if (!clipDragBeforeRef.current[clipId] && dataRef.current) {
            clipDragBeforeRef.current[clipId] = snapshotEditor(dataRef.current);
          }
        }}
        onWorkAreaChange={handleWorkAreaChange}
        captionsEnabled={project.captions_enabled}
        onToggleCaptions={() => {
          void api.updateCaptionVisibility(projectId, !project.captions_enabled).then((updated) => {
            setData((prev) => (prev ? { ...prev, project: updated } : prev));
          }).catch((e) => setAssetMessage(e instanceof Error ? e.message : "Could not update captions."));
        }}
        onToggleClipEnabled={(clip) => commitClipPatch(clip.id, { enabled: !clip.enabled }, 50)}
        onUpdateHook={(clipId, start, end) =>
          commitClipPatch(
            clipId,
            { hook_start_time: start, hook_end_time: end, hook_duration: Math.max(0.5, end - start) },
            120
          )
        }
        onUpdatePlacement={(placementId, patch) =>
          handlePlacementUpdate(
            placementId,
            patch as Partial<Pick<AssetPlacementModel, "start_time" | "end_time" | "asset_start_time" | "volume" | "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height" | "opacity" | "enabled" | "track_id">>
          )
        }
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onAssetDrop={handleTimelineAssetDrop}
        onInvalidAssetDrop={setAssetMessage}
        onContextMenu={openContextMenu}
      />

      <ExportModal
        open={exportModalOpen}
        job={exportJob}
        onClose={() => setExportModalOpen(false)}
      />
      {contextMenu && (
        <div
          className="fixed inset-0 z-[100]"
          onClick={() => setContextMenu(null)}
          onContextMenu={(event) => {
            event.preventDefault();
            setContextMenu(null);
          }}
        >
          <div
            role="menu"
            aria-label="Editor commands"
            onClick={(event) => event.stopPropagation()}
            className="fixed z-[101] w-52 rounded-lg border border-zinc-700 bg-zinc-950 p-1.5 shadow-2xl"
            style={{
              left: `${Math.max(8, Math.min(contextMenu.x, window.innerWidth - 216))}px`,
              top: `${Math.max(8, Math.min(contextMenu.y, window.innerHeight - 280))}px`,
            }}
          >
            {contextHasSelection && (
              <>
                {contextParts.clips.length > 0 && hasContextAction("clip", "split") && (
                  <>
                    <button role="menuitem" disabled={!canSplitAtPlayhead} onClick={() => runContextCommand("split")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40">Split at playhead</button>
                    <button role="menuitem" onClick={() => runContextCommand("mute")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">{data.clips.find((clip) => clip.id === contextParts.clips[0])?.muted ? "Unmute clip" : "Mute clip"}</button>
                    <button role="menuitem" onClick={() => runContextCommand("trim-to-playhead")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Trim to playhead</button>
                  </>
                )}
                {contextParts.captions.length > 0 && hasContextAction("caption", "edit-caption") && (
                  <>
                    <button role="menuitem" onClick={() => { setRightTab("captions"); setContextMenu(null); }} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Edit caption</button>
                    <button role="menuitem" disabled={!canSplitCaption(contextParts.captions[0])} onClick={() => runContextCommand("split-caption")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40">Split caption</button>
                    <button role="menuitem" disabled={!captionNextCue(contextParts.captions[0])} onClick={() => runContextCommand("merge-caption")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40">Merge with next caption</button>
                  </>
                )}
                {contextParts.hooks.length > 0 && hasContextAction("hook", "edit-hook") && (
                  <button role="menuitem" onClick={() => { setRightTab("style"); setContextMenu(null); }} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Edit hook text</button>
                )}
                <button role="menuitem" onClick={() => runContextCommand("cut")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Cut</button>
                <button role="menuitem" onClick={() => runContextCommand("copy")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Copy</button>
                <button role="menuitem" disabled={!canPaste} onClick={() => runContextCommand("paste")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-40">Paste at playhead</button>
                <button role="menuitem" onClick={() => runContextCommand("duplicate")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Duplicate</button>
                {contextHasVisualPlacement && hasContextAction("placement", "fit-canvas") && (
                  <>
                    <button role="menuitem" onClick={() => runContextCommand("fit-canvas")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Fit visual assets to canvas</button>
                    <button role="menuitem" onClick={() => runContextCommand("bring-forward")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Bring forward</button>
                    <button role="menuitem" onClick={() => runContextCommand("send-backward")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Send backward</button>
                  </>
                )}
                <div className="my-1 border-t border-zinc-800" />
                <button role="menuitem" onClick={() => runContextCommand("delete")} className="w-full rounded px-2 py-1.5 text-left text-xs text-rose-300 hover:bg-zinc-800">Delete</button>
              </>
            )}
            {!contextHasSelection && canPaste && hasContextAction("empty", "paste") && (
              <button role="menuitem" onClick={() => runContextCommand("paste")} className="w-full rounded px-2 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800">Paste at playhead</button>
            )}
            <button role="menuitem" onClick={() => runContextCommand("select-all")} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-800">
              <ListChecks className="h-3.5 w-3.5" /> Select all
            </button>
            {contextHasSelection && (
              <button role="menuitem" onClick={() => runContextCommand("clear")} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-800">
                <Eraser className="h-3.5 w-3.5" /> Clear selection
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
