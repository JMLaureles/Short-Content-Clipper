import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  Loader2,
  Palette,
  RefreshCw,
  Settings,
  Type,
} from "lucide-react";
import { api, subscribeJobEvents } from "../api";
import { CaptionsTab } from "../components/CaptionsTab";
import { ClipsPanel } from "../components/ClipsPanel";
import { ExportModal } from "../components/ExportModal";
import { StyleTab } from "../components/StyleTab";
import { TimelineWorkArea } from "../components/TimelineWorkArea";
import { VideoPreview916 } from "../components/VideoPreview916";
import type { CaptionOverride, ClipModel, JobModel, ProjectDetailResponse } from "../types";

interface Props {
  projectId: string;
  onBack: () => void;
  onOpenSettings: () => void;
  onStartReanalyze: (projectTitle: string, jobId: string) => void;
}

export function EditorPage({ projectId, onBack, onOpenSettings, onStartReanalyze }: Props) {
  const [data, setData] = useState<ProjectDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<"captions" | "style">("captions");
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [savingLabel, setSavingLabel] = useState<string | null>(null);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportJob, setExportJob] = useState<JobModel | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const patchTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const exportUnsubRef = useRef<(() => void) | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await api.getProject(projectId);
      setData(detail);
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
      Object.values(patchTimersRef.current).forEach(clearTimeout);
    };
  }, [loadDetail]);

  const activeClip = useMemo(
    () => data?.clips.find((c) => c.id === activeClipId) ?? data?.clips[0] ?? null,
    [data, activeClipId]
  );

  const words = data?.transcript?.words ?? [];
  const enabledCount = data?.clips.filter((c) => c.enabled).length ?? 0;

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

  const commitClipPatch = useCallback((clipId: string, patch: Partial<ClipModel>, debounceMs = 280) => {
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
        const updated = await api.updateClip(clipId, patch);
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            clips: prev.clips.map((c) => (c.id === clipId ? updated : c)),
          };
        });
        setSavingLabel("Saved");
        setTimeout(() => setSavingLabel((s) => (s === "Saved" ? null : s)), 1500);
      } catch {
        setSavingLabel("Save failed");
      }
    }, debounceMs);
  }, []);

  const handleWorkAreaChange = (clipId: string, start: number, end: number, commit: boolean) => {
    const segments = [{ start, end }];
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
      commitClipPatch(clipId, { start_time: start, end_time: end, segments }, 120);
    }
  };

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
      setActiveClipId(created.id);
      seekTo(created.start_time);
    } catch {
      // ignore
    }
  };

  const handleDeleteClip = async (clip: ClipModel) => {
    if (!data) return;
    try {
      await api.deleteClip(clip.id);
      const nextClips = data.clips.filter((c) => c.id !== clip.id);
      setData({ ...data, clips: nextClips });
      if (activeClipId === clip.id) {
        setActiveClipId(nextClips[0]?.id ?? null);
      }
    } catch {
      // ignore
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
      });
      onStartReanalyze(p.title, res.job.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to re-analyze");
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

  return (
    <div className="h-screen flex flex-col bg-[#09090b] text-zinc-100 overflow-hidden">
      {/* Top Studio Bar */}
      <header className="h-13 shrink-0 border-b border-zinc-800 bg-zinc-950 px-4 flex items-center justify-between gap-4">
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
          <button
            onClick={() => void handleReanalyze()}
            title="Re-run AI highlight selection using existing transcript"
            className="hidden sm:flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
            Re-run AI
          </button>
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
              words={words}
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
            />
          ) : (
            <div className="text-sm text-zinc-500">Video source unavailable.</div>
          )}
        </main>

        {/* Right: Captions & Style Tabs */}
        <aside className="flex flex-col h-full min-h-0 border-l border-zinc-800/80 bg-zinc-950/90 overflow-hidden">
          <div className="flex border-b border-zinc-800/80 shrink-0">
            <button
              onClick={() => setRightTab("captions")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold uppercase tracking-wider border-b-2 transition ${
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
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold uppercase tracking-wider border-b-2 transition ${
                rightTab === "style"
                  ? "border-cyan-500 text-white bg-cyan-500/5"
                  : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              Framing & Hook
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {activeClip ? (
              rightTab === "captions" ? (
                <CaptionsTab
                  clip={activeClip}
                  words={words}
                  currentTime={currentTime}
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
        activeClip={activeClip}
        duration={effectiveDuration}
        currentTime={currentTime}
        onSelectClip={handleSelectClip}
        onSeek={seekTo}
        onWorkAreaChange={handleWorkAreaChange}
      />

      <ExportModal
        open={exportModalOpen}
        job={exportJob}
        onClose={() => setExportModalOpen(false)}
      />
    </div>
  );
}
