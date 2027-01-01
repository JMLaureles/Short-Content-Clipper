import { useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Sparkles,
  XCircle,
} from "lucide-react";
import { api, subscribeJobEvents } from "../api";
import type { JobModel } from "../types";

interface Props {
  projectTitle: string;
  projectId: string;
  jobId: string;
  onCompleted: () => void;
  onJobStarted: (job: JobModel) => void;
  onBack: () => void;
}

const STAGES = [
  { key: "ingest", label: "Preparing video" },
  { key: "audio", label: "Extracting audio" },
  { key: "transcribe", label: "Transcribing speech (Whisper)" },
  { key: "highlights", label: "Selecting viral highlights (AI)" },
  { key: "saving", label: "Building clip layers & captions" },
];

export function ProcessingPage({
  projectTitle,
  projectId,
  jobId,
  onCompleted,
  onJobStarted,
  onBack,
}: Props) {
  const [job, setJob] = useState<JobModel | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [jobId]);

  useEffect(() => {
    return subscribeJobEvents(jobId, (updated) => {
      setJob(updated);
      if (updated.status === "completed") {
        setTimeout(() => onCompleted(), 650);
      }
    });
  }, [jobId, onCompleted]);

  const isFailed = job?.status === "failed";
  const isDone = job?.status === "completed";
  const isCancelled = job?.status === "cancelled";
  const isTerminal = isFailed || isDone || isCancelled;

  const currentStageIdx = (() => {
    if (!job) return 0;
    if (job.status === "completed" || job.stage === "done") return STAGES.length;
    if (["transcribe_skipped", "transcribe_reused", "transcribe_done"].includes(job.stage)) {
      return 3;
    }
    const found = STAGES.findIndex((s) => s.key === job.stage);
    return found >= 0 ? found : 0;
  })();

  const cancel = async () => {
    setActing(true);
    setActionError(null);
    try {
      setJob(await api.cancelJob(jobId));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not cancel processing.");
    } finally {
      setActing(false);
    }
  };

  const restart = async (withoutTranscription: boolean, forceRetranscribe = false) => {
    setActing(true);
    setActionError(null);
    try {
      const { job: nextJob } = await api.processProject(projectId, {
        transcription_mode: withoutTranscription ? "off" : undefined,
        force_retranscribe: forceRetranscribe,
      });
      onJobStarted(nextJob);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Could not restart processing.");
    } finally {
      setActing(false);
    }
  };

  const analysisStatus = job?.result?.highlight_analysis_status;
  const fallbackResult =
    (typeof analysisStatus === "string" && analysisStatus.startsWith("fallback_")) ||
    (job?.message.includes("fallback") ?? false);

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-3xl border border-zinc-800 bg-zinc-950 p-8 shadow-2xl space-y-7">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-400">
              <Sparkles className="w-3.5 h-3.5" />
              AI Clipping Pipeline
            </div>
            <h2 className="text-xl font-bold text-white line-clamp-1">{projectTitle}</h2>
            <p className="text-xs text-zinc-400">
              Elapsed: {Math.floor(elapsed / 60)}m {elapsed % 60}s
            </p>
          </div>
          {isFailed ? (
            <XCircle className="w-8 h-8 text-rose-400 shrink-0" />
          ) : isCancelled ? (
            <XCircle className="w-8 h-8 text-amber-400 shrink-0" />
          ) : isDone ? (
            <CheckCircle2 className="w-8 h-8 text-emerald-400 shrink-0" />
          ) : (
            <Loader2 className="w-8 h-8 text-violet-400 animate-spin shrink-0" />
          )}
        </div>

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300 truncate pr-4">
              {job?.message || "Connecting to processing pipeline..."}
            </span>
            <span className="font-mono text-violet-300 shrink-0">
              {Math.round(job?.progress ?? 0)}%
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-zinc-900 border border-zinc-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                isFailed
                  ? "bg-rose-500"
                  : isDone
                  ? "bg-emerald-500"
                  : "bg-gradient-to-r from-violet-600 via-purple-500 to-cyan-400"
              }`}
              style={{ width: `${Math.max(4, Math.min(100, job?.progress ?? 4))}%` }}
            />
          </div>
        </div>

        {/* Stage List */}
        <div className="space-y-2.5">
          {STAGES.map((stage, idx) => {
            const done = idx < currentStageIdx || isDone;
            const active = idx === currentStageIdx && !isTerminal;
            return (
              <div
                key={stage.key}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm transition ${
                  done
                    ? "border-emerald-500/20 bg-emerald-500/5 text-emerald-200"
                    : active
                    ? "border-violet-500/40 bg-violet-500/10 text-white"
                    : "border-zinc-900 bg-zinc-900/30 text-zinc-500"
                }`}
              >
                {done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : active ? (
                  <Loader2 className="w-4 h-4 text-violet-400 animate-spin shrink-0" />
                ) : (
                  <span className="w-4 h-4 rounded-full border border-zinc-700 shrink-0" />
                )}
                <span>{stage.label}</span>
              </div>
            );
          })}
        </div>

        {isFailed && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 space-y-2">
            <p className="text-xs font-semibold text-rose-300">Processing Error</p>
            <p className="text-xs text-rose-200 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
              {job?.error || job?.message}
            </p>
          </div>
        )}

        {job?.status === "running" && job.cancel_requested && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            Cancellation requested. The current operation will finish before the job becomes cancelled.
            If Whisper is running, it cannot be interrupted safely and this may take a while.
          </div>
        )}
        {isCancelled && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            Processing was cancelled after the active worker stopped. You can restart without transcription.
          </div>
        )}
        {isDone && fallbackResult && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            {analysisStatus === "fallback_no_candidates"
              ? "Time-based fallback clips were created because transcript analysis returned no usable candidates."
              : "Time-based fallback clips were created; transcript-based AI highlight analysis was not performed."}
          </div>
        )}
        {actionError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            {actionError}
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Home
          </button>
          {isDone && (
            <button
              onClick={onCompleted}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition"
            >
              Open Editor
            </button>
          )}
        </div>
        {!isTerminal && job && !job.cancel_requested && (
          <button
            disabled={acting}
            onClick={() => void cancel()}
            className="w-full rounded-xl border border-rose-500/30 px-4 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/10 disabled:opacity-50"
          >
            {acting ? "Requesting cancellation..." : "Cancel processing"}
          </button>
        )}
        {(isCancelled || isFailed) && (
          <div className="space-y-2 border-t border-zinc-800 pt-4">
            <p className="text-xs text-zinc-400">
              Restart reuses a downloaded source video when available; YouTube downloads that failed are retried from the original URL.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                disabled={acting}
                onClick={() => void restart(false)}
                className="rounded-xl border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                Retry with saved settings
              </button>
              <button
                disabled={acting}
                onClick={() => void restart(true)}
                className="rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                Restart without transcription
              </button>
              <button
                disabled={acting}
                onClick={() => void restart(false, true)}
                className="rounded-xl border border-cyan-700 px-3 py-2 text-xs text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-50"
              >
                Force retranscribe
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
