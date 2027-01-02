import type {
  AssetPlacementModel,
  CaptionCue,
  ClipModel,
} from "../types";

export interface EditorSnapshot {
  clips: ClipModel[];
  caption_cues: CaptionCue[];
  asset_placements: AssetPlacementModel[];
}

export interface EditorHistoryEntry {
  before: EditorSnapshot;
  after: EditorSnapshot;
}

export interface EditorHistory {
  past: EditorHistoryEntry[];
  future: EditorHistoryEntry[];
  present: EditorSnapshot | null;
  nextSequence: number;
  nextToCommit: number;
  pending: Map<number, { before: EditorSnapshot; after: EditorSnapshot } | null>;
}

export function createEditorHistory(present: EditorSnapshot | null = null): EditorHistory {
  return {
    past: [],
    future: [],
    present,
    nextSequence: 0,
    nextToCommit: 0,
    pending: new Map(),
  };
}

export function resetEditorHistory(
  history: EditorHistory,
  present: EditorSnapshot
): void {
  history.past = [];
  history.future = [];
  history.present = present;
  history.nextSequence = 0;
  history.nextToCommit = 0;
  history.pending.clear();
}

export function clipPatchChangesClip(
  clip: ClipModel,
  patch: Partial<ClipModel>
): boolean {
  for (const [key, value] of Object.entries(patch)) {
    if (
      key === "updated_at" ||
      key === "export_path" ||
      key === "export_url"
    ) continue;
    if (value !== undefined &&
      JSON.stringify((clip as unknown as Record<string, unknown>)[key]) !==
        JSON.stringify(value)
    ) return true;
  }
  return false;
}

export function editorSnapshotsEqual(
  left: EditorSnapshot,
  right: EditorSnapshot
): boolean {
  const canonical = (snapshot: EditorSnapshot) => ({
    clips: snapshot.clips.map((clip) => {
      const copy = { ...clip } as Record<string, unknown>;
      delete copy.updated_at;
      delete copy.export_path;
      delete copy.export_url;
      return copy;
    }),
    caption_cues: snapshot.caption_cues,
    asset_placements: snapshot.asset_placements.map((placement) => {
      const copy = { ...placement } as Record<string, unknown>;
      delete copy.updated_at;
      return copy;
    }),
  });
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

export function beginEditorHistoryEdit(history: EditorHistory): number {
  return history.nextSequence++;
}

export function completeEditorHistoryEdit(
  history: EditorHistory,
  sequence: number,
  before: EditorSnapshot,
  after: EditorSnapshot
): number {
  if (sequence < history.nextToCommit || history.pending.has(sequence)) return 0;
  history.pending.set(sequence, { before, after });
  return drainPendingEdits(history);
}

export function cancelEditorHistoryEdit(history: EditorHistory, sequence: number): number {
  if (sequence < history.nextToCommit || history.pending.has(sequence)) return 0;
  history.pending.set(sequence, null);
  return drainPendingEdits(history);
}

export function hasPendingEditorHistoryEdits(history: EditorHistory): boolean {
  return history.pending.size > 0;
}

export function commitEditorHistoryMove(
  history: EditorHistory,
  direction: "undo" | "redo",
  entry: EditorHistoryEntry,
  restoredPresent?: EditorSnapshot
): boolean {
  const from = direction === "undo" ? history.past : history.future;
  const to = direction === "undo" ? history.future : history.past;
  if (from[from.length - 1] !== entry) return false;

  from.pop();
  to.push(entry);
  history.present =
    restoredPresent ?? (direction === "undo" ? entry.before : entry.after);
  return true;
}

function drainPendingEdits(history: EditorHistory): number {
  let committed = 0;
  while (history.pending.has(history.nextToCommit)) {
    const change = history.pending.get(history.nextToCommit);
    history.pending.delete(history.nextToCommit);
    history.nextToCommit += 1;
    if (!change) continue;

    const before = history.present ?? change.before;
    const after = mergeEditorSnapshotChanges(change.before, change.after, before);
    history.present = after;
    if (editorSnapshotsEqual(before, after)) continue;

    history.past.push({ before, after });
    if (history.past.length > 50) history.past.shift();
    history.future = [];
    committed += 1;
  }
  return committed;
}

export function mergeEditorSnapshotChanges(
  base: EditorSnapshot,
  changed: EditorSnapshot,
  current: EditorSnapshot
): EditorSnapshot {
  return {
    clips: mergeCollection(base.clips, changed.clips, current.clips, (clip) => clip.id),
    caption_cues: mergeCollection(
      base.caption_cues,
      changed.caption_cues,
      current.caption_cues,
      (cue) =>
        cue.id === null
          ? `draft:${cue.start}:${cue.end}:${cue.text}`
          : `id:${cue.id}`
    ),
    asset_placements: mergeCollection(
      base.asset_placements,
      changed.asset_placements,
      current.asset_placements,
      (placement) => placement.id
    ),
  };
}

function mergeCollection<T extends object>(
  base: T[],
  changed: T[],
  current: T[],
  getKey: (item: T, index: number) => string
): T[] {
  const baseByKey = new Map(base.map((item, index) => [getKey(item, index), item]));
  const changedByKey = new Map(changed.map((item, index) => [getKey(item, index), item]));
  const result = current.map((item) => ({ ...item }));
  const removedKeys = new Set<string>();
  for (let index = 0; index < base.length; index += 1) {
    const key = getKey(base[index], index);
    if (!changedByKey.has(key)) removedKeys.add(key);
  }

  const retained = result.filter((item, index) => !removedKeys.has(getKey(item, index)));
  const retainedIndexByKey = new Map(
    retained.map((item, index) => [getKey(item, index), index])
  );
  for (let index = 0; index < changed.length; index += 1) {
    const item = changed[index];
    const key = getKey(item, index);
    const baseItem = baseByKey.get(key);
    const currentIndex = retainedIndexByKey.get(key);
    if (!baseItem) {
      if (currentIndex === undefined) {
        retained.push({ ...item });
        retainedIndexByKey.set(key, retained.length - 1);
      } else {
        retained[currentIndex] = { ...item };
      }
      continue;
    }

    if (currentIndex === undefined) {
      retained.push({ ...item });
      retainedIndexByKey.set(key, retained.length - 1);
      continue;
    }

    retained[currentIndex] = mergeChangedFields(
      baseItem,
      item,
      retained[currentIndex]
    );
  }
  return retained;
}

function mergeChangedFields<T extends object>(base: T, changed: T, current: T): T {
  const baseFields = base as Record<string, unknown>;
  const changedFields = changed as Record<string, unknown>;
  const merged = { ...current } as Record<string, unknown>;
  const keys = new Set([...Object.keys(baseFields), ...Object.keys(changedFields)]);
  for (const key of keys) {
    const inBase = Object.prototype.hasOwnProperty.call(baseFields, key);
    const inChanged = Object.prototype.hasOwnProperty.call(changedFields, key);
    if (inBase === inChanged && JSON.stringify(baseFields[key]) === JSON.stringify(changedFields[key])) {
      continue;
    }
    if (inChanged) merged[key] = changedFields[key];
    else delete merged[key];
  }
  return merged as T;
}
