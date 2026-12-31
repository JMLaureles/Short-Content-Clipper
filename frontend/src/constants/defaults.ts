export const DEFAULT_PROMPT =
  "Turn my long video into an engaging, self-contained short (9:16, 30–60 seconds). Identify the most compelling moments and organize them around a clear central idea, event, or experience. Open with a strong moment from the original video and add concise, attention-grabbing hook text when it strengthens the opening. Remove unnecessary pauses, repetition, and irrelevant footage, and preserve the context needed to understand the story. Do not add any lists. Keep the pacing natural and finish with a satisfying ending.";

export const LAYER_COLORS = [
  "#8b5cf6", // violet
  "#06b6d4", // cyan
  "#f59e0b", // amber
  "#10b981", // emerald
  "#ec4899", // pink
  "#3b82f6", // blue
  "#f97316", // orange
  "#a855f7", // purple
];

export function formatTime(seconds: number, showDecimals = false): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  if (showDecimals) {
    const tenths = Math.floor((safe - Math.floor(safe)) * 10);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
