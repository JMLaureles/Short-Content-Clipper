export interface EditorSelectionParts {
  clips: string[];
  hooks: string[];
  placements: string[];
  captions: number[];
}

export function partitionEditorSelection(ids: Iterable<string>): EditorSelectionParts {
  const parts: EditorSelectionParts = {
    clips: [],
    hooks: [],
    placements: [],
    captions: [],
  };
  for (const id of ids) {
    if (id.startsWith("clip:")) parts.clips.push(id.slice(5));
    else if (id.startsWith("placement:")) parts.placements.push(id.slice(10));
    else if (id.startsWith("caption:")) {
      const cueId = Number(id.slice(8));
      if (Number.isInteger(cueId) && cueId >= 0) parts.captions.push(cueId);
    } else if (id.startsWith("hook:")) parts.hooks.push(id.slice(5));
  }
  return parts;
}

export function insertionTime(
  projectDuration: number,
  itemDuration: number,
  requestedTime: number
): number {
  const maxStart = Math.max(0, projectDuration - itemDuration);
  return Math.max(0, Math.min(maxStart, requestedTime));
}

export function contextMenuSelection(
  existing: Iterable<string>,
  target: string | null
): Set<string> {
  const ids = new Set(existing);
  if (ids.size > 0) return ids;
  return target ? new Set([target]) : new Set();
}

export function nextAvailablePlacementTrack(
  preferredTrack: number,
  assetType: "footage" | "image" | "audio",
  placements: Array<{
    asset_type: "footage" | "image" | "audio";
    track_id?: number;
    start_time: number;
    end_time: number;
  }>,
  startTime: number,
  endTime: number
): number {
  let track = Math.max(0, preferredTrack);
  while (
    placements.some((placement) =>
      placement.asset_type === assetType &&
      (placement.track_id ?? 0) === track &&
      placement.start_time < endTime &&
      placement.end_time > startTime
    )
  ) {
    track += 1;
  }
  return track;
}
