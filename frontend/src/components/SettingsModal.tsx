import { useEffect, useState } from "react";
import { CheckCircle2, Cpu, KeyRound, RefreshCw, Server, X, XCircle } from "lucide-react";
import { api } from "../api";
import type { SettingsStatus } from "../types";

interface Props {
  open: boolean;
  onClose: () => void;
  onUpdated?: (status: SettingsStatus) => void;
}

export function SettingsModal({ open, onClose, onUpdated }: Props) {
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);

  const [ollamaUrl, setOllamaUrl] = useState("http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState("qwen3.5:4b");
  const [geminiKey, setGeminiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState("gemini-2.5-flash");
  const [whisperModel, setWhisperModel] = useState("small");

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await api.getSettingsStatus();
      setStatus(s);
      setOllamaUrl(s.ollama_base_url);
      setOllamaModel(s.ollama_model);
      setGeminiModel(s.gemini_model);
      setWhisperModel(s.whisper_model);
      onUpdated?.(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setSavedMsg(false);
      void refresh();
    }
  }, [open]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSavedMsg(false);
    try {
      const payload: Record<string, string> = {
        ollama_base_url: ollamaUrl,
        ollama_model: ollamaModel,
        gemini_model: geminiModel,
        whisper_model: whisperModel,
      };
      if (geminiKey.trim()) {
        payload.gemini_api_key = geminiKey.trim();
      }
      const updated = await api.updateSettings(payload);
      setStatus(updated);
      setGeminiKey("");
      setSavedMsg(true);
      onUpdated?.(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const StatusBadge = ({ ok, label }: { ok: boolean; label: string }) => (
    <div
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
        ok
          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
          : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
      }`}
    >
      {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
      {label}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div>
            <h2 className="text-base font-semibold text-white">Studio Settings & Health</h2>
            <p className="text-xs text-zinc-400">Configure local Ollama, optional Gemini API, and Whisper.</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Health Checks */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                System Status
              </span>
              <button
                onClick={() => void refresh()}
                disabled={loading}
                className="flex items-center gap-1 text-xs text-violet-400 hover:text-violet-300"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <StatusBadge ok={!!status?.ffmpeg_available} label={status?.ffmpeg_available ? "FFmpeg OK" : "FFmpeg Missing"} />
              <StatusBadge ok={!!status?.ollama_available} label={status?.ollama_available ? "Ollama Online" : "Ollama Offline"} />
              <StatusBadge ok={!!status?.gemini_configured} label={status?.gemini_configured ? "Gemini Key Set" : "Gemini Optional"} />
              <StatusBadge
                ok={!!status?.cuda_available}
                label={status?.cuda_available ? "CUDA GPU Ready" : "Whisper CPU Mode"}
              />
            </div>
            {status?.ffmpeg_path && (
              <p className="text-[11px] text-zinc-500 truncate">FFmpeg: {status.ffmpeg_path}</p>
            )}
          </div>

          {/* Ollama */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-zinc-200">
              <Server className="w-4 h-4 text-violet-400" />
              Ollama (Local)
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Base URL</label>
                <input
                  value={ollamaUrl}
                  onChange={(e) => setOllamaUrl(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Default Model</label>
                {status?.ollama_models?.length ? (
                  <select
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                  >
                    {status.ollama_models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    placeholder="qwen3.5:4b"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-violet-500 focus:outline-none"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Gemini */}
          <div className="space-y-3 pt-2 border-t border-zinc-800/80">
            <div className="flex items-center gap-2 text-sm font-medium text-zinc-200">
              <KeyRound className="w-4 h-4 text-cyan-400" />
              Google Gemini API (Optional Free Tier)
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  API Key {status?.gemini_configured && <span className="text-emerald-400">(currently saved)</span>}
                </label>
                <input
                  type="password"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                  placeholder={status?.gemini_configured ? "Leave blank to keep existing key" : "AIza..."}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Gemini Model</label>
                <input
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  placeholder="gemini-2.5-flash"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Whisper */}
          <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
            <div className="flex items-center gap-2 text-sm font-medium text-zinc-200">
              <Cpu className="w-4 h-4 text-amber-400" />
              Transcription (faster-whisper)
            </div>
            <select
              value={whisperModel}
              onChange={(e) => setWhisperModel(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
            >
              <option value="tiny">tiny (fastest, lowest accuracy)</option>
              <option value="base">base (very fast)</option>
              <option value="small">small (recommended for RTX 4050)</option>
              <option value="medium">medium (slower, higher accuracy)</option>
            </select>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}
          {savedMsg && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300">
              Settings saved to backend/.env
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-zinc-800 bg-zinc-900/40">
          <button
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-sm text-zinc-300 hover:bg-zinc-800 transition"
          >
            Close
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm font-medium text-white transition disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </div>
    </div>
  );
}
