import { CheckCircle2, Download, FolderOpen, Loader2, X, XCircle } from "lucide-react";
import { api } from "../api";
import type { JobModel } from "../types";

interface Props {
  open: boolean;
  job: JobModel | null;
  onClose: () => void;
}

export function ExportModal({ open, job, onClose }: Props) {
  if (!open || !job) return null;

  const isRunning = job.status === "queued" || job.status === "running";
  const isDone = job.status === "completed";
  const isFailed = job.status === "failed";
  const exported = job.result?.exported ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <h2 className="text-base font-semibold text-white">Export 9:16 MP4</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3">
            {isRunning && <Loader2 className="w-6 h-6 text-violet-400 animate-spin shrink-0" />}
            {isDone && <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />}
            {isFailed && <XCircle className="w-6 h-6 text-rose-400 shrink-0" />}
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">
                {isRunning ? "Rendering your short(s)..." : isDone ? "Export finished!" : "Export failed"}
              </p>
              <p className="text-xs text-zinc-400 truncate">{job.message}</p>
            </div>
          </div>

          <div className="w-full h-2.5 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                isFailed ? "bg-rose-500" : isDone ? "bg-emerald-500" : "bg-gradient-to-r from-violet-500 to-cyan-400"
              }`}
              style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }}
            />
          </div>

          {isFailed && job.error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 whitespace-pre-wrap max-h-36 overflow-y-auto">
              {job.error}
            </div>
          )}

          {exported.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {exported.map((item) => (
                <div
                  key={item.clip_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{item.title}</p>
                    <p className="text-[11px] text-zinc-500 truncate">1080×1920 · H.264 MP4</p>
                  </div>
                  <a
                    href={item.download_url}
                    download
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white shrink-0 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/40">
          <button
            onClick={() => void api.openExportsFolder()}
            className="flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white transition"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Open exports folder
          </button>
          <button
            onClick={onClose}
            className="rounded-lg bg-zinc-800 hover:bg-zinc-700 px-4 py-1.5 text-sm text-white transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
