import { useEffect, useRef, useState } from "react";
import {
  Clock,
  Film,
  FileImage,
  FileVideo,
  Link2,
  Loader2,
  Music2,
  Settings,
  Sparkles,
  Trash2,
  UploadCloud,
  Youtube,
} from "lucide-react";
import { api } from "../api";
import { getOutputDimensionError, OutputDimensionsControl } from "../components/OutputDimensionsControl";
import { DEFAULT_PROMPT, formatTime } from "../constants/defaults";
import type {
  AIProvider,
  ClipMode,
  JobModel,
  ProjectModel,
  SettingsStatus,
  TranscriptionMode,
} from "../types";

interface Props {
  settings: SettingsStatus | null;
  onOpenSettings: () => void;
  onProjectStarted: (project: ProjectModel, job: JobModel) => void;
  onOpenProject: (projectId: string) => void;
}

export function HomePage({ settings, onOpenSettings, onProjectStarted, onOpenProject }: Props) {
  const [sourceTab, setSourceTab] = useState<"upload" | "youtube">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [supplementalFiles, setSupplementalFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [provider, setProvider] = useState<AIProvider>("ollama");
  const [mode, setMode] = useState<ClipMode>("multi");
  const [maxClips, setMaxClips] = useState(5);
  const [overlapThreshold, setOverlapThreshold] = useState(0.75);
  const [minDuration, setMinDuration] = useState(25);
  const [maxDuration, setMaxDuration] = useState(60);
  const [transcriptionMode, setTranscriptionMode] = useState<TranscriptionMode>("auto");
  const [transcriptionLanguage, setTranscriptionLanguage] = useState("ja");
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [outputWidth, setOutputWidth] = useState(1080);
  const [outputHeight, setOutputHeight] = useState(1920);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recentProjects, setRecentProjects] = useState<ProjectModel[]>([]);
  const [supplementalPreviewUrls, setSupplementalPreviewUrls] = useState<Record<number, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const supplementalFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = supplementalFiles.reduce<Record<number, string>>((result, asset, index) => {
      if (asset.type.startsWith("image/")) {
        result[index] = URL.createObjectURL(asset);
      }
      return result;
    }, {});
    setSupplementalPreviewUrls(urls);
    return () => {
      Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
    };
  }, [supplementalFiles]);

  const appendSupplementalFiles = (files: File[]) => {
    const supported = files.filter((asset) =>
      asset.type.startsWith("image/") ||
      asset.type.startsWith("video/") ||
      asset.type.startsWith("audio/")
    );
    if (!supported.length) {
      setError("Choose an image, video, or audio supplement.");
      return;
    }
    setSupplementalFiles((current) => {
      const known = new Set(current.map((asset) => `${asset.name}:${asset.size}:${asset.lastModified}`));
      return [
        ...current,
        ...supported.filter((asset) =>
          !known.has(`${asset.name}:${asset.size}:${asset.lastModified}`)
        ),
      ];
    });
    setError(null);
  };

  const loadProjects = async () => {
    try {
      const list = await api.listProjects();
      setRecentProjects(list);
    } catch {
      // Backend might still be starting up
    }
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (sourceTab === "upload" && !file) {
      setError("Please select or drop a video file first.");
      return;
    }
    if (sourceTab === "youtube" && !youtubeUrl.trim()) {
      setError("Please paste a YouTube video link.");
      return;
    }
    if (provider === "gemini" && settings && !settings.gemini_configured) {
      setError("Gemini API key is not configured yet. Open Settings to add it, or switch to Ollama.");
      return;
    }
    const dimensionError = getOutputDimensionError(outputWidth, outputHeight);
    if (dimensionError) {
      setError(dimensionError);
      return;
    }

    setSubmitting(true);
    try {
      const res =
        sourceTab === "upload" && file
          ? await api.uploadProject({
              file,
              title: title.trim() || undefined,
              prompt,
              provider,
              model: provider === "gemini" ? settings?.gemini_model : settings?.ollama_model,
              mode,
              min_duration: minDuration,
              max_duration: maxDuration,
              max_clips: mode === "single" ? 1 : maxClips,
              overlap_threshold: overlapThreshold,
              transcription_mode: transcriptionMode,
              transcription_language:
                transcriptionMode === "specified" ? transcriptionLanguage : undefined,
              captions_enabled: captionsEnabled,
              output_width: outputWidth,
              output_height: outputHeight,
              supplementalFiles,
            })
          : await api.createYouTubeProject({
              url: youtubeUrl.trim(),
              title: title.trim() || undefined,
              prompt,
              provider,
              model: provider === "gemini" ? settings?.gemini_model : settings?.ollama_model,
              mode,
              min_duration: minDuration,
              max_duration: maxDuration,
              max_clips: mode === "single" ? 1 : maxClips,
              overlap_threshold: overlapThreshold,
              transcription_mode: transcriptionMode,
              transcription_language:
                transcriptionMode === "specified" ? transcriptionLanguage : undefined,
              captions_enabled: captionsEnabled,
              output_width: outputWidth,
              output_height: outputHeight,
              supplementalFiles,
            });
      onProjectStarted(res.project, res.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start processing.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProject = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await api.deleteProject(id);
      setRecentProjects((prev) => prev.filter((p) => p.id !== id));
    } catch {
      // ignore
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      setError(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      {/* Header */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/70 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 h-15 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-violet-500/20">
              <Film className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white leading-none">
                Content Clipper
              </h1>
              <p className="text-[11px] text-zinc-500 mt-0.5">Local-first AI Shorts Studio</p>
            </div>
          </div>

          <button
            onClick={onOpenSettings}
            className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 transition"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                settings?.ffmpeg_available && (settings?.ollama_available || settings?.gemini_configured)
                  ? "bg-emerald-400"
                  : "bg-amber-400"
              }`}
            />
            <Settings className="w-3.5 h-3.5 text-zinc-400" />
            <span>
              {settings?.ollama_available
                ? `Ollama · ${settings.ollama_model}`
                : settings?.gemini_configured
                ? `Gemini · ${settings.gemini_model}`
                : "Settings"}
            </span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10 space-y-12">
        {/* Hero */}
        <div className="text-center space-y-3 max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-300">
            <Sparkles className="w-3.5 h-3.5" />
            9:16 Vertical Shorts for YouTube, Reels & TikTok
          </div>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Turn long videos into viral shorts on your PC
          </h2>
          <p className="text-sm text-zinc-400">
            Upload a file or drop a YouTube link. Whisper transcribes word-by-word, your AI picks the best standalone moments, and you fine-tune layers & captions before exporting MP4.
          </p>
        </div>

        {/* Main Generator Form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl border border-zinc-800 bg-zinc-950/90 shadow-2xl overflow-hidden"
        >
          {/* Source Toggle */}
          <div className="flex border-b border-zinc-800 bg-zinc-900/40 p-2 gap-2">
            <button
              type="button"
              onClick={() => setSourceTab("upload")}
              className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition ${
                sourceTab === "upload"
                  ? "bg-zinc-800 text-white shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <UploadCloud className="w-4 h-4 text-violet-400" />
              Upload Video File
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("youtube")}
              className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition ${
                sourceTab === "youtube"
                  ? "bg-zinc-800 text-white shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Youtube className="w-4 h-4 text-rose-400" />
              Paste YouTube Link
            </button>
          </div>

          <div className="p-6 space-y-6">
            {/* Input Area */}
            {sourceTab === "upload" ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition ${
                  dragActive
                    ? "border-violet-500 bg-violet-500/10"
                    : file
                    ? "border-emerald-500/50 bg-emerald-500/5"
                    : "border-zinc-800 bg-zinc-900/30 hover:border-zinc-600"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*,.mp4,.mov,.mkv,.webm,.m4v"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (selected) {
                      setFile(selected);
                      setError(null);
                    }
                  }}
                />
                {file ? (
                  <div className="space-y-1.5">
                    <Film className="w-8 h-8 text-emerald-400 mx-auto" />
                    <p className="text-sm font-medium text-white">{file.name}</p>
                    <p className="text-xs text-zinc-400">
                      {(file.size / (1024 * 1024)).toFixed(1)} MB · Click to change video
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <UploadCloud className="w-9 h-9 text-zinc-500 mx-auto" />
                    <p className="text-sm font-medium text-zinc-200">
                      Drop your video here, or click to browse
                    </p>
                    <p className="text-xs text-zinc-500">Supports MP4, MOV, MKV, WEBM</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-400">YouTube URL</label>
                <div className="relative">
                  <Link2 className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 pl-10 pr-4 py-3 text-sm text-white placeholder:text-zinc-600 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <section
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                appendSupplementalFiles(Array.from(event.dataTransfer.files));
              }}
              className="rounded-xl border border-zinc-800 bg-zinc-900/30 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-zinc-200">Supplementary assets</h3>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Add footage, images, or audio for manual editing. AI receives filenames and descriptions only; it does not inspect media content.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => supplementalFileInputRef.current?.click()}
                  className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  Add assets
                </button>
                <input
                  ref={supplementalFileInputRef}
                  type="file"
                  multiple
                  accept="video/*,image/*,audio/*"
                  className="hidden"
                  onChange={(event) => {
                    appendSupplementalFiles(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
              </div>
              {supplementalFiles.length > 0 && (
                <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {supplementalFiles.map((asset, index) => (
                    <li
                      key={`${asset.name}-${asset.size}-${index}`}
                      className="relative min-w-0 rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden"
                    >
                      {supplementalPreviewUrls[index] ? (
                        <img
                          src={supplementalPreviewUrls[index]}
                          alt=""
                          className="h-20 w-full object-cover"
                        />
                      ) : (
                        <div className="h-20 w-full flex items-center justify-center text-zinc-500">
                          {asset.type.startsWith("video/")
                            ? <FileVideo className="h-6 w-6" />
                            : asset.type.startsWith("audio/")
                              ? <Music2 className="h-6 w-6" />
                              : <FileImage className="h-6 w-6" />}
                        </div>
                      )}
                      <div className="px-2 py-1.5 border-t border-zinc-800">
                        <p className="truncate text-[11px] text-zinc-300" title={asset.name}>{asset.name}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setSupplementalFiles((current) =>
                            current.filter((_, itemIndex) => itemIndex !== index)
                          )
                        }
                        className="absolute right-1.5 top-1.5 rounded-full border border-zinc-700/80 bg-zinc-950/90 p-1 text-zinc-400 hover:text-rose-300"
                        aria-label={`Remove ${asset.name}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Optional Project Title */}
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Project Title <span className="text-zinc-600">(optional)</span>
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Auto-filled from filename or YouTube title"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
              />
            </div>

            {/* AI Prompt */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-zinc-300">AI Clipping Prompt</label>
                <button
                  type="button"
                  onClick={() => setPrompt(DEFAULT_PROMPT)}
                  className="text-[11px] text-violet-400 hover:text-violet-300"
                >
                  Reset to default prompt
                </button>
              </div>
              <textarea
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 leading-relaxed focus:border-violet-500 focus:outline-none resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                <label className="block text-xs font-medium text-zinc-200" htmlFor="transcription-mode">
                  Transcription
                </label>
                <select
                  id="transcription-mode"
                  value={transcriptionMode}
                  onChange={(e) => setTranscriptionMode(e.target.value as TranscriptionMode)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  <option value="auto">Auto-detect language</option>
                  <option value="specified">Specify language</option>
                  <option value="off">Skip transcription</option>
                </select>
                {transcriptionMode === "specified" ? (
                  <select
                    aria-label="Whisper language"
                    value={transcriptionLanguage}
                    onChange={(e) => setTranscriptionLanguage(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                  >
                    <option value="en">English</option>
                    <option value="ja">Japanese</option>
                    <option value="es">Spanish</option>
                    <option value="fr">French</option>
                    <option value="de">German</option>
                    <option value="ko">Korean</option>
                    <option value="zh">Chinese</option>
                  </select>
                ) : (
                  <p className="text-[11px] text-zinc-500">
                    {transcriptionMode === "off"
                      ? "No transcript-based highlight analysis; time-based clips will be created."
                      : "Whisper detects the spoken language automatically."}
                  </p>
                )}
              </div>
              <label className="flex items-start gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={captionsEnabled}
                  onChange={(e) => setCaptionsEnabled(e.target.checked)}
                  className="mt-0.5 accent-violet-500"
                />
                <span>
                  <span className="block text-xs font-medium text-zinc-200">
                    Generate speech captions
                  </span>
                  <span className="mt-1 block text-[11px] text-zinc-500">
                    Independent of transcription and highlight analysis. Hook overlays remain enabled.
                  </span>
                </span>
              </label>
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                <OutputDimensionsControl
                  width={outputWidth}
                  height={outputHeight}
                  onChange={(width, height) => {
                    setOutputWidth(width);
                    setOutputHeight(height);
                  }}
                />
              </div>
            </div>

            {/* Options Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
              <div className="space-y-1">
                <label className="block text-[11px] uppercase tracking-wider text-zinc-500">
                  Clip Mode
                </label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as ClipMode)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  <option value="multi">Multiple Clips (Layers)</option>
                  <option value="single">Single Short</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] uppercase tracking-wider text-zinc-500">
                  AI Provider
                </label>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as AIProvider)}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                >
                  <option value="ollama">
                    Ollama ({settings?.ollama_model ?? "qwen3.5:4b"})
                  </option>
                  <option value="gemini">
                    Gemini API ({settings?.gemini_model ?? "gemini-2.5-flash"})
                  </option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] uppercase tracking-wider text-zinc-500">
                  Target Length (s)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={5}
                    max={120}
                    value={minDuration}
                    onChange={(e) => setMinDuration(Number(e.target.value))}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-center text-white focus:border-violet-500 focus:outline-none"
                  />
                  <span className="text-zinc-600 text-xs">–</span>
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={maxDuration}
                    onChange={(e) => setMaxDuration(Number(e.target.value))}
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-center text-white focus:border-violet-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] uppercase tracking-wider text-zinc-500">
                  Requested Clips
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  disabled={mode === "single"}
                  value={mode === "single" ? 1 : maxClips}
                  onChange={(e) => setMaxClips(Number(e.target.value))}
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none disabled:opacity-50"
                />
              </div>

              <div className="space-y-1">
                <label
                  className="block text-[11px] uppercase tracking-wider text-zinc-500"
                  htmlFor="overlap-threshold"
                >
                  Near-Duplicate Threshold
                </label>
                <input
                  id="overlap-threshold"
                  type="range"
                  min={35}
                  max={95}
                  step={5}
                  value={Math.round(overlapThreshold * 100)}
                  onChange={(e) => setOverlapThreshold(Number(e.target.value) / 100)}
                  className="w-full accent-violet-500"
                  aria-label="Near-duplicate overlap threshold"
                />
                <p className="text-[10px] leading-relaxed text-zinc-500">
                  Higher overlap and similar transcript text are both required to reject a clip.
                  {` ${Math.round(overlapThreshold * 100)}%`}
                </p>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-2xl bg-gradient-to-r from-violet-600 via-purple-600 to-cyan-500 hover:opacity-95 py-3.5 text-sm font-semibold text-white shadow-lg shadow-violet-600/25 flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Starting AI Pipeline...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Generate Shorts
                </>
              )}
            </button>
          </div>
        </form>

        {/* Recent Projects */}
        {recentProjects.length > 0 && (
          <section className="space-y-4">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              Recent Projects
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {recentProjects.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onOpenProject(p.id)}
                  className="group rounded-2xl border border-zinc-800 bg-zinc-950/80 hover:border-violet-500/60 p-4 cursor-pointer transition space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-zinc-900 border border-zinc-800 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400">
                      {p.source_type === "youtube" ? (
                        <Youtube className="w-3 h-3 text-rose-400" />
                      ) : (
                        <Film className="w-3 h-3 text-violet-400" />
                      )}
                      {p.source_type}
                    </span>
                    <button
                      onClick={(e) => void handleDeleteProject(e, p.id)}
                      className="p-1 text-zinc-600 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition"
                      title="Delete project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <h4 className="text-sm font-semibold text-white line-clamp-1">{p.title}</h4>
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span className="flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3" />
                      {formatTime(p.duration)}
                    </span>
                    <span>
                      {p.clip_count} clip{p.clip_count === 1 ? "" : "s"} ·{" "}
                      <span className={p.status === "ready" ? "text-emerald-400" : "text-amber-400"}>
                        {p.status}
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
