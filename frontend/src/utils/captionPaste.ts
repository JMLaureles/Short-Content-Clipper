import type { CaptionCue } from "../types";

export function pasteCaptionGroup(
  cues: readonly CaptionCue[],
  projectDuration: number,
  playhead: number,
  duplicate = false
): CaptionCue[] {
  if (cues.length === 0) return [];
  const earliestStart = Math.min(...cues.map((cue) => cue.start));
  return shiftCaptionGroup(
    cues,
    projectDuration,
    duplicate ? earliestStart + 0.5 : playhead
  );
}

export function shiftCaptionGroup(
  cues: readonly CaptionCue[],
  projectDuration: number,
  requestedStart: number
): CaptionCue[] {
  if (cues.length === 0 || projectDuration <= 0) return [];

  const earliestStart = Math.min(...cues.map((cue) => cue.start));
  const latestEnd = Math.max(...cues.map((cue) => cue.end));
  const groupDuration = Math.min(projectDuration, Math.max(0, latestEnd - earliestStart));
  const groupStart = Math.max(
    0,
    Math.min(Math.max(0, requestedStart), projectDuration - groupDuration)
  );
  const offset = groupStart - earliestStart;

  return cues.map((cue) => {
    const duration = Math.min(projectDuration, Math.max(0, cue.end - cue.start));
    const start = Math.max(0, Math.min(projectDuration - duration, cue.start + offset));
    return {
      ...cue,
      id: null,
      start,
      end: start + duration,
    };
  });
}
