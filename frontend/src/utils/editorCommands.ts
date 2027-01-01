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
