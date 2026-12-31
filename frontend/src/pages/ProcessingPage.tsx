import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, Loader2, Sparkles, XCircle } from "lucide-react";
import { subscribeJobEvents } from "../api";
import type { JobModel } from "../types";

interface Props {
  projectTitle: string;
  jobId: string;
  onCompleted: () => void;
  onBack: () => void;
}

const STAGES = [
  { key: "ingest", label: "Preparing video" },
  { key: "audio", label: "Extracting audio" },
  { key: "transcribe", label: "Transcribing speech (Whisper)" },
  { key: "highlights", label: "Selecting viral highlights (AI)" },
  { key: "saving", label: "Building clip layers & captions" },
];

export function ProcessingPage({ projectTitle, jobId, onCompleted, onBack }: Props) {
  const [job, setJob] = useState<JobModel | null>(null);
  const [elapsed, setElapsed] = useState(0);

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

  const currentStageIdx = (() => {
    if (!job) return 0;
    if (job.status === "completed" || job.stage === "done") return STAGES.length;
    const found = STAGES.findIndex((s) => s.key === job.stage);
    return found >= 0 ? found : 0;
  })();

  const isFailed = job?.status === "failed";
  const isDone = job?.status === "completed";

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
            const active = idx === currentStageIdx && !isDone && !isFailed;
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
      </div>
    </div>
  );
}
