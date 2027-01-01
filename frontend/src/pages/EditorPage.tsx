import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ClipboardCheck,
  Download,
  Loader2,
  Palette,
  Redo2,
  RefreshCw,
  Scissors,
  Settings,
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
import type {
  CaptionCue,
  AssetPlacementModel,
  ProjectAssetModel,
  CaptionOverride,
  ClipModel,
  JobModel,
  ProjectDetailResponse,
  WordToken,
} from "../types";

interface Props {
  projectId: string;
  onBack: () => void;
  onOpenSettings: () => void;
  onStartReanalyze: (projectTitle: string, jobId: string) => void;
}

interface EditorSnapshot {
  clips: ClipModel[];
  caption_cues: CaptionCue[];
}

interface EditorHistoryEntry {
  before: EditorSnapshot;
  after: EditorSnapshot;
}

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
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);
  const [proposalMessage, setProposalMessage] = useState<string | null>(null);
  const [assetMessage, setAssetMessage] = useState<string | null>(null);
  const [assetBusy, setAssetBusy] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [, setHistoryVersion] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportJob, setExportJob] = useState<JobModel | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const patchTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const captionSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportUnsubRef = useRef<(() => void) | null>(null);
  const dataRef = useRef<ProjectDetailResponse | null>(null);
  const patchBeforeRef = useRef<Record<string, EditorSnapshot>>({});
  const clipDragBeforeRef = useRef<Record<string, EditorSnapshot>>({});
  const captionEditBeforeRef = useRef<EditorSnapshot | null>(null);
  const placementSaveSequenceRef = useRef<Record<string, number>>({});
  const placementSaveQueuesRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const clipSaveSequenceRef = useRef<Record<string, number>>({});
  const clipSaveQueuesRef = useRef<Map<string, Promise<unknown>>>(new Map());
  const historyRef = useRef<{ past: EditorHistoryEntry[]; future: EditorHistoryEntry[] }>({
    past: [],
    future: [],
  });

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const recordEdit = useCallback((before: EditorSnapshot, after: EditorSnapshot) => {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const history = historyRef.current;
    history.past.push({ before, after });
    if (history.past.length > 50) history.past.shift();
    history.future = [];
    setHistoryVersion((version) => version + 1);
  }, []);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await api.getProject(projectId);
      setData(detail);
      if (detail.ai_proposals.some((proposal) => proposal.status === "pending")) {
        setRightTab("proposals");
      }
      setOutputWidthDraft(detail.project.output_width);
      setOutputHeightDraft(detail.project.output_height);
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
      if (!current) return;

      await api.updateCaptionCues(projectId, snapshot.caption_cues);
      const targetIds = new Set(snapshot.clips.map((clip) => clip.id));
      for (const clip of current.clips) {
        if (!targetIds.has(clip.id)) await api.deleteClip(clip.id);
      }

      const currentIds = new Set(current.clips.map((clip) => clip.id));
      for (const clip of snapshot.clips) {
        if (!currentIds.has(clip.id)) {
          await api.createClip(projectId, {
            id: clip.id,
            layer_index: clip.layer_index,
            title: clip.title,
            start_time: clip.start_time,
            end_time: clip.end_time,
            hook_text: clip.hook_text,
            caption_template_id: clip.caption_template_id,
          });
        }
        await serializeByKey(
          clipSaveQueuesRef.current,
          clip.id,
          () => api.updateClip(clip.id, clipUpdatePayload(clip))
        );
      }

      const restored = await api.getProject(projectId);
      dataRef.current = restored;
      setData(restored);
      setActiveClipId((currentId) =>
        restored.clips.some((clip) => clip.id === currentId)
          ? currentId
          : restored.clips[0]?.id ?? null
      );
    },
    [projectId]
  );

  const applyHistory = useCallback(
    async (direction: "undo" | "redo") => {
      if (historyBusy) return;
      const history = historyRef.current;
      const source = direction === "undo" ? history.past : history.future;
      const entry = source[source.length - 1];
      if (!entry) return;
      setHistoryBusy(true);
      try {
        await restoreSnapshot(direction === "undo" ? entry.before : entry.after);
        source.pop();
        (direction === "undo" ? history.future : history.past).push(entry);
        setHistoryVersion((version) => version + 1);
        setSavingLabel(direction === "undo" ? "Edit undone" : "Edit redone");
      } catch (e) {
        setSavingLabel(e instanceof Error ? e.message : `Could not ${direction} edit.`);
      } finally {
        setHistoryBusy(false);
      }
    },
    [historyBusy, restoreSnapshot]
  );

  const undoEdit = useCallback(() => void applyHistory("undo"), [applyHistory]);
  const redoEdit = useCallback(() => void applyHistory("redo"), [applyHistory]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.matches("input, textarea, select, [role='textbox']"))
      ) {
        return;
      }
      if (event.key === "Escape") {
        setSelectedIds(new Set());
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redoEdit();
        else undoEdit();
      } else if (key === "y") {
        event.preventDefault();
        redoEdit();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [redoEdit, undoEdit, setSelectedIds]);

  const commitClipPatch = useCallback((
    clipId: string,
    patch: Partial<ClipModel>,
    debounceMs = 280,
    beforeOverride?: EditorSnapshot
  ) => {
    const currentData = dataRef.current;
    const before = beforeOverride ?? patchBeforeRef.current[clipId] ??
      (currentData ? snapshotEditor(currentData) : null);
    if (before) patchBeforeRef.current[clipId] = before;
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
      };
    });

    if (patchTimersRef.current[clipId]) {
      clearTimeout(patchTimersRef.current[clipId]);
    }
    setSavingLabel("Saving...");
    patchTimersRef.current[clipId] = setTimeout(async () => {
      try {
        const updated = await serializeByKey(
          clipSaveQueuesRef.current,
          clipId,
          () => api.updateClip(clipId, patch)
        );
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            clips: prev.clips.map((c) => (c.id === clipId ? updated : c)),
          };
        });
        setSavingLabel("Saved");
        setTimeout(() => setSavingLabel((s) => (s === "Saved" ? null : s)), 1500);
        if (before) {
          recordEdit(
            before,
            {
              ...before,
              clips: before.clips.map((clip) => clip.id === clipId ? updated : clip),
            }
          );
        }
        delete patchBeforeRef.current[clipId];
      } catch (e) {
        delete patchBeforeRef.current[clipId];
        setSavingLabel(e instanceof Error ? e.message : "Save failed");
      }
    }, debounceMs);
  }, [recordEdit]);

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
      if (!captionEditBeforeRef.current && dataRef.current) {
        captionEditBeforeRef.current = snapshotEditor(dataRef.current);
      }
      const changedIds = new Set(
        (data?.caption_cues ?? [])
          .filter((cue): cue is CaptionCue & { id: number } => cue.id !== null)
          .filter((oldCue) => {
            const updated = captionCues.find((cue) => cue.id === oldCue.id);
            return !updated || updated.text !== oldCue.text;
          })
          .map((cue) => cue.id)
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              caption_cues: captionCues,
              clips:
                changedIds.size === 0
                  ? prev.clips
                  : prev.clips.map((clip) => {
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
            }
          : prev
      );
      if (captionSaveTimerRef.current) clearTimeout(captionSaveTimerRef.current);
      if (
        captionCues.some(
          (cue) =>
            !cue.text.trim() ||
            !Number.isFinite(cue.start) ||
            !Number.isFinite(cue.end) ||
            cue.start < 0 ||
            cue.end <= cue.start ||
            cue.end > (data?.project.duration ?? 0)
        )
      ) {
        setSavingLabel("Caption cue needs text and valid source timing");
        return;
      }
      setSavingLabel("Saving captions...");
      captionSaveTimerRef.current = setTimeout(async () => {
        try {
          const savedCues = await api.updateCaptionCues(projectId, captionCues);
          setData((prev) => (prev ? { ...prev, caption_cues: savedCues } : prev));
          const before = captionEditBeforeRef.current;
          if (before) {
            const after = dataRef.current
              ? snapshotEditor(dataRef.current)
              : before;
            after.caption_cues = savedCues.map((cue) => ({ ...cue }));
            recordEdit(before, after);
          }
          captionEditBeforeRef.current = null;
          setSavingLabel("Captions saved");
          setTimeout(
            () => setSavingLabel((value) => value === "Captions saved" ? null : value),
            1500
          );
        } catch (e) {
          captionEditBeforeRef.current = null;
          setSavingLabel(e instanceof Error ? e.message : "Could not save captions.");
        }
      }, 350);
    },
    [data?.caption_cues, data?.project.duration, projectId, recordEdit]
  );

  const handleTogglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (activeClip && (v.currentTime < activeClip.start_time || v.currentTime >= activeClip.end_time)) {
        v.currentTime = activeClip.start_time;
      }
      v.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const handleAddManualClip = async () => {
    if (!data) return;
    const before = snapshotEditor(data);
    const dur = Math.max(10, videoDuration || data.project.duration || 60);
    const start = Math.min(Math.max(0, currentTime), Math.max(0, dur - 10));
    const end = Math.min(dur, start + 30);
    try {
      const created = await api.createClip(projectId, {
        title: `Clip Layer ${data.clips.length + 1}`,
        start_time: Number(start.toFixed(2)),
        end_time: Number(end.toFixed(2)),
      });
      setData((prev) => (prev ? { ...prev, clips: [...prev.clips, created] } : prev));
      recordEdit(before, { ...before, clips: [...before.clips, created] });
      setActiveClipId(created.id);
      seekTo(created.start_time);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add a clip.");
    }
  };

  const handleDeleteClip = async (clip: ClipModel) => {
    if (!data) return;
    const before = snapshotEditor(data);
    try {
      await api.deleteClip(clip.id);
      const nextClips = data.clips.filter((c) => c.id !== clip.id);
      setData({ ...data, clips: nextClips });
      recordEdit(before, { ...before, clips: nextClips });
      if (activeClipId === clip.id) {
        setActiveClipId(nextClips[0]?.id ?? null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the clip.");
    }
  };

  const handleSplitClip = async () => {
    if (!activeClip || !data) return;
    const before = snapshotEditor(data);
    try {
      const split = await api.splitClip(activeClip.id, currentTime);
      const nextClips = data.clips
        .map((clip) => (clip.id === split.left.id ? split.left : clip))
        .concat(split.right)
        .sort((a, b) => a.layer_index - b.layer_index);
      setData((prev) => (prev ? { ...prev, clips: nextClips } : prev));
      setActiveClipId(split.right.id);
      recordEdit(before, { ...before, clips: nextClips });
      setSavingLabel("Clip split");
    } catch (e) {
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
      const project = await api.updateOutputDimensions(
        projectId,
        outputWidthDraft,
        outputHeightDraft
      );
      setData((prev) => (prev ? { ...prev, project } : prev));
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
    if (!window.confirm(`Delete ${asset.filename} and its timeline placements?`)) return;
    try {
      await api.deleteProjectAsset(projectId, asset.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              assets: prev.assets.filter((item) => item.id !== asset.id),
              asset_placements: prev.asset_placements.filter(
                (placement) => placement.asset_id !== asset.id
              ),
            }
          : prev
      );
    } catch (e) {
      setAssetMessage(e instanceof Error ? e.message : "Could not delete the asset.");
    }
  };

  const handlePlaceAsset = async (asset: ProjectAssetModel) => {
    if (!data) return;
    const start = Math.min(currentTime, data.project.duration);
    const remaining = data.project.duration - start;
    const requestedDuration = asset.asset_type === "image" ? 5 : asset.duration;
    const end = start + Math.min(requestedDuration, remaining);
    if (end <= start) {
      setAssetMessage("There is no remaining source timeline at the current playhead.");
      return;
    }
    try {
      const placement = await api.createAssetPlacement(projectId, {
        asset_id: asset.id,
        start_time: Number(start.toFixed(2)),
        end_time: Number(end.toFixed(2)),
        asset_start_time: 0,
        volume: 1,
        canvas_x: 0.35,
        canvas_y: 0.35,
        canvas_width: 0.3,
        canvas_height: 0.3,
        opacity: 1,
        track_id: 0,
      });
      setData((prev) =>
        prev ? { ...prev, asset_placements: [...prev.asset_placements, placement] } : prev
      );
      setAssetMessage(null);
    } catch (e) {
      setAssetMessage(e instanceof Error ? e.message : "Could not place the asset.");
    }
  };

  const handlePlacementUpdate = async (
    placementId: string,
    patch: Partial<Pick<AssetPlacementModel, "start_time" | "end_time" | "asset_start_time" | "volume" | "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height" | "opacity" | "enabled" | "track_id">>
  ) => {
    const sequence = (placementSaveSequenceRef.current[placementId] ?? 0) + 1;
    placementSaveSequenceRef.current[placementId] = sequence;
    try {
      const updated = await serializeByKey(
        placementSaveQueuesRef.current,
        placementId,
        () => api.updateAssetPlacement(projectId, placementId, patch)
      );
      if (sequence !== placementSaveSequenceRef.current[placementId]) return;
      setData((prev) =>
        prev
          ? {
              ...prev,
              asset_placements: prev.asset_placements.map((item) =>
                item.id === placementId ? updated : item
              ),
            }
          : prev
      );
      setAssetMessage(null);
    } catch (e) {
      if (sequence !== placementSaveSequenceRef.current[placementId]) throw e;
      setAssetMessage(e instanceof Error ? e.message : "Could not update the placement.");
      setSavingLabel(e instanceof Error ? e.message : "Could not update the placement.");
      throw e;
    }
  };

  const handlePlacementDelete = async (placementId: string) => {
    try {
      await api.deleteAssetPlacement(projectId, placementId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              asset_placements: prev.asset_placements.filter((item) => item.id !== placementId),
            }
          : prev
      );
    } catch (e) {
      setAssetMessage(e instanceof Error ? e.message : "Could not remove the placement.");
    }
  };

  const handleCanvasHookUpdate = async (patch: Partial<ClipModel>) => {
    if (!activeClip) return;
    const clipId = activeClip.id;
    const sequence = (clipSaveSequenceRef.current[clipId] ?? 0) + 1;
    clipSaveSequenceRef.current[clipId] = sequence;
    try {
      setSavingLabel("Saving hook transform...");
      const updated = await serializeByKey(
        clipSaveQueuesRef.current,
        clipId,
        () => api.updateClip(clipId, patch)
      );
      if (sequence !== clipSaveSequenceRef.current[clipId]) return;
      setData((prev) =>
        prev
          ? {
              ...prev,
              clips: prev.clips.map((clip) => (clip.id === clipId ? updated : clip)),
            }
          : prev
      );
      setSavingLabel("Hook transform saved");
      setTimeout(
        () => setSavingLabel((value) => value === "Hook transform saved" ? null : value),
        1500
      );
    } catch (e) {
      if (sequence !== clipSaveSequenceRef.current[clipId]) throw e;
      setSavingLabel(e instanceof Error ? e.message : "Could not save hook transform.");
      throw e;
    }
  };

  useEffect(() => {
    const handleDeleteSelection = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.matches("input, textarea, select, [role='textbox']"))
      ) return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (selectedIds.size === 0) return;
      event.preventDefault();
      const clipIds = new Set<string>();
      const captionIds = new Set<number>();
      const placementIds = new Set<string>();
      const hookClipIds = new Set<string>();
      selectedIds.forEach((id) => {
        if (id.startsWith("clip:")) clipIds.add(id.slice(5));
        else if (id.startsWith("placement:")) placementIds.add(id.slice(10));
        else if (id.startsWith("caption:")) captionIds.add(Number(id.slice(8)));
        else if (id.startsWith("hook:")) hookClipIds.add(id.slice(5));
      });

      if (captionIds.size > 0) {
        const cues = dataRef.current?.caption_cues ?? [];
        handleCaptionCuesChange(cues.filter((cue) => cue.id === null || !captionIds.has(cue.id)));
      }

      placementIds.forEach((placementId) => {
        void handlePlacementDelete(placementId);
      });

      clipIds.forEach((clipId) => {
        const clip = dataRef.current?.clips.find((item) => item.id === clipId);
        if (clip) void handleDeleteClip(clip);
      });

      hookClipIds.forEach((clipId) => {
        if (!clipIds.has(clipId)) {
          void commitClipPatch(clipId, { hook_text: "", hook_enabled: false }, 120);
        }
      });
      setSelectedIds(new Set());
    };
    window.addEventListener("keydown", handleDeleteSelection);
    return () => window.removeEventListener("keydown", handleDeleteSelection);
  }, [selectedIds, handleCaptionCuesChange, commitClipPatch]);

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
                <button
                  onClick={() => void saveOutputDimensions()}
                  className="mt-3 w-full rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  Save output dimensions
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
            disabled={historyBusy || historyRef.current.past.length === 0}
            title="Undo last clip or caption edit (Ctrl/Cmd+Z)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void redoEdit()}
            disabled={historyBusy || historyRef.current.future.length === 0}
            title="Redo edit (Ctrl/Cmd+Shift+Z or Ctrl+Y)"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
          >
            <Redo2 className="h-4 w-4" />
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
              <Scissors className="h-4 w-4" />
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
              muted={muted}
              onTogglePlay={handleTogglePlay}
              onToggleMute={() => setMuted((m) => !m)}
              onRestartClip={() => {
                if (activeClip) seekTo(activeClip.start_time);
              }}
              onTimeUpdate={setCurrentTime}
              onLoadedMetadata={(d) => {
                if (d > 0) setVideoDuration(d);
              }}
              onUpdatePlacement={handlePlacementUpdate}
              onUpdateClip={handleCanvasHookUpdate}
              selectedIds={selectedIds}
              onSelectionChange={setSelectedIds}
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
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
      />

      <ExportModal
        open={exportModalOpen}
        job={exportJob}
        onClose={() => setExportModalOpen(false)}
      />
    </div>
  );
}
