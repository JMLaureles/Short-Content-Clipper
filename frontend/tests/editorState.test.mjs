import assert from "node:assert/strict";
import test from "node:test";
import { pasteCaptionGroup } from "../src/utils/captionPaste.ts";
import { addAssetPlacement } from "../src/utils/editorData.ts";
import {
  beginEditorHistoryEdit,
  cancelEditorHistoryEdit,
  commitEditorHistoryMove,
  completeEditorHistoryEdit,
  createEditorHistory,
  resetEditorHistory,
  clipPatchChangesClip,
  editorSnapshotsEqual,
} from "../src/utils/editorHistory.ts";

function placement(id, canvasX) {
  return { id, asset_id: `asset-${id}`, canvas_x: canvasX };
}

function snapshot(asset_placements = [], clips = [], caption_cues = []) {
  return { clips, caption_cues, asset_placements };
}

function defer() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("D3 no-op clips and snapshots ignore server-only fields", () => {
  const clip = {
    id: "clip-1",
    start_time: 2,
    end_time: 8,
    segments: [{ start: 2, end: 8 }],
    updated_at: "old",
    export_path: null,
    export_url: null,
  };
  assert.equal(
    clipPatchChangesClip(clip, {
      start_time: 2,
      end_time: 8,
      segments: [{ start: 2, end: 8 }],
    }),
    false
  );
  assert.equal(
    editorSnapshotsEqual(
      snapshot([], [{ ...clip, updated_at: "old" }]),
      snapshot([], [{ ...clip, updated_at: "new", export_path: "/tmp/export.mp4" }])
    ),
    true
  );
});

test("resetting editor history removes stale undo and redo entries", () => {
  const initial = snapshot([placement("A", 0.1)]);
  const history = createEditorHistory(initial);
  const sequence = beginEditorHistoryEdit(history);
  completeEditorHistoryEdit(
    history,
    sequence,
    initial,
    snapshot([placement("A", 0.8)])
  );

  assert.equal(history.past.length, 1);
  const current = snapshot([], [
    { id: "new-ai-clip", title: "AI result" },
  ]);
  resetEditorHistory(history, current);
  assert.equal(history.past.length, 0);
  assert.equal(history.future.length, 0);
  assert.equal(history.pending.size, 0);
  assert.deepEqual(history.present, current);
});

test("concurrent asset-drop responses merge into the latest editor data", async () => {
  let current = { asset_placements: [], untouched: "preserved" };
  const first = defer();
  const second = defer();
  const applyResult = async (request) => {
    const created = await request;
    current = addAssetPlacement(current, created);
  };
  const firstDrop = applyResult(first.promise);
  const secondDrop = applyResult(second.promise);

  second.resolve(placement("second", 0.6));
  await secondDrop;
  first.resolve(placement("first", 0.2));
  await firstDrop;

  assert.deepEqual(
    current.asset_placements.map((item) => item.id).sort(),
    ["first", "second"]
  );
  assert.equal(current.untouched, "preserved");
});

test("a failed asset-create request does not block a later drop or history recovery", async () => {
  let current = { asset_placements: [] };
  const history = createEditorHistory(snapshot());
  const failedSequence = beginEditorHistoryEdit(history);
  const successfulSequence = beginEditorHistoryEdit(history);
  const failed = defer();
  const successful = defer();
  const persist = async (sequence, request) => {
    const before = snapshot(current.asset_placements);
    try {
      const created = await request;
      current = addAssetPlacement(current, created);
      completeEditorHistoryEdit(
        history,
        sequence,
        before,
        snapshot([...before.asset_placements, created])
      );
    } catch (error) {
      cancelEditorHistoryEdit(history, sequence);
      throw error;
    }
  };
  const firstDrop = persist(failedSequence, failed.promise);
  const secondDrop = persist(successfulSequence, successful.promise);

  successful.resolve(placement("survivor", 0.6));
  await secondDrop;
  failed.reject(new Error("temporary API failure"));
  await assert.rejects(firstDrop, /temporary API failure/);

  assert.deepEqual(current.asset_placements.map((item) => item.id), ["survivor"]);
  assert.deepEqual(history.present.asset_placements.map((item) => item.id), ["survivor"]);
  assert.equal(history.pending.size, 0);
});

test("out-of-order placement saves become independent sequential undo and redo edits", () => {
  const initial = snapshot([placement("A", 0.1), placement("B", 0.2)]);
  const history = createEditorHistory(initial);
  const editA = beginEditorHistoryEdit(history);
  const editB = beginEditorHistoryEdit(history);
  const beforeA = snapshot([placement("A", 0.1), placement("B", 0.2)]);
  const afterA = snapshot([placement("A", 0.8), placement("B", 0.2)]);
  const beforeB = snapshot([placement("A", 0.1), placement("B", 0.2)]);
  const afterB = snapshot([placement("A", 0.1), placement("B", 0.9)]);

  assert.equal(completeEditorHistoryEdit(history, editB, beforeB, afterB), 0);
  assert.equal(history.past.length, 0);
  assert.equal(completeEditorHistoryEdit(history, editA, beforeA, afterA), 2);
  assert.deepEqual(history.present.asset_placements.map((item) => item.canvas_x), [0.8, 0.9]);

  const undoB = history.past.at(-1);
  assert.equal(commitEditorHistoryMove(history, "undo", undoB), true);
  assert.deepEqual(history.present.asset_placements.map((item) => item.canvas_x), [0.8, 0.2]);
  const undoA = history.past.at(-1);
  assert.equal(commitEditorHistoryMove(history, "undo", undoA), true);
  assert.deepEqual(history.present.asset_placements.map((item) => item.canvas_x), [0.1, 0.2]);

  const redoA = history.future.at(-1);
  assert.equal(commitEditorHistoryMove(history, "redo", redoA), true);
  const redoB = history.future.at(-1);
  assert.equal(commitEditorHistoryMove(history, "redo", redoB), true);
  assert.deepEqual(history.present.asset_placements.map((item) => item.canvas_x), [0.8, 0.9]);
});

test("concurrent hook and clip edits on different clips remain independently undoable", () => {
  const initial = snapshot([], [
    { id: "clip-a", title: "A", hook_rotation: 0 },
    { id: "clip-b", title: "B", hook_rotation: 0 },
  ]);
  const history = createEditorHistory(initial);
  const editA = beginEditorHistoryEdit(history);
  const editB = beginEditorHistoryEdit(history);
  const afterA = snapshot([], [
    { id: "clip-a", title: "A", hook_rotation: 30 },
    { id: "clip-b", title: "B", hook_rotation: 0 },
  ]);
  const afterB = snapshot([], [
    { id: "clip-a", title: "A", hook_rotation: 0 },
    { id: "clip-b", title: "B edited", hook_rotation: 0 },
  ]);

  completeEditorHistoryEdit(history, editB, initial, afterB);
  completeEditorHistoryEdit(history, editA, initial, afterA);
  commitEditorHistoryMove(history, "undo", history.past.at(-1));
  assert.deepEqual(
    history.present.clips.map(({ title, hook_rotation }) => ({ title, hook_rotation })),
    [
      { title: "A", hook_rotation: 30 },
      { title: "B", hook_rotation: 0 },
    ]
  );
});

test("failed API edits release later history events without recording the failure", async () => {
  const initial = snapshot([placement("A", 0.1), placement("B", 0.2)]);
  const history = createEditorHistory(initial);
  const failed = beginEditorHistoryEdit(history);
  const successful = beginEditorHistoryEdit(history);
  const after = snapshot([placement("A", 0.1), placement("B", 0.7)]);

  const save = async (sequence, request, result) => {
    try {
      await request;
      return completeEditorHistoryEdit(history, sequence, initial, result);
    } catch (error) {
      cancelEditorHistoryEdit(history, sequence);
      throw error;
    }
  };
  await assert.rejects(
    save(failed, Promise.reject(new Error("temporary API failure")), initial)
  );
  assert.equal(await save(successful, Promise.resolve(), after), 1);
  assert.equal(history.past.length, 1);
  assert.deepEqual(history.present.asset_placements.map((item) => item.canvas_x), [0.1, 0.7]);
  assert.equal(history.pending.size, 0);
});

test("placement creation and deletion can each be undone and redone", () => {
  const initial = snapshot();
  const created = placement("created", 0.4);
  const history = createEditorHistory(initial);

  const createSequence = beginEditorHistoryEdit(history);
  completeEditorHistoryEdit(history, createSequence, initial, snapshot([created]));
  const deleteBefore = snapshot([created]);
  const deleteAfter = snapshot();
  const deleteSequence = beginEditorHistoryEdit(history);
  completeEditorHistoryEdit(history, deleteSequence, deleteBefore, deleteAfter);

  commitEditorHistoryMove(history, "undo", history.past.at(-1));
  assert.deepEqual(history.present.asset_placements, [created]);
  commitEditorHistoryMove(history, "undo", history.past.at(-1));
  assert.deepEqual(history.present.asset_placements, []);
  commitEditorHistoryMove(history, "redo", history.future.at(-1));
  assert.deepEqual(history.present.asset_placements, [created]);
  commitEditorHistoryMove(history, "redo", history.future.at(-1));
  assert.deepEqual(history.present.asset_placements, []);
});

test("restored placement IDs become the next undo baseline", () => {
  const initial = snapshot();
  const history = createEditorHistory(initial);
  const original = placement("server-id-1", 0.4);
  const createSequence = beginEditorHistoryEdit(history);
  completeEditorHistoryEdit(history, createSequence, initial, snapshot([original]));

  commitEditorHistoryMove(history, "undo", history.past.at(-1));
  const recreated = placement("server-id-2", 0.4);
  commitEditorHistoryMove(
    history,
    "redo",
    history.future.at(-1),
    snapshot([recreated])
  );

  const edited = placement("server-id-2", 0.8);
  const editSequence = beginEditorHistoryEdit(history);
  completeEditorHistoryEdit(
    history,
    editSequence,
    snapshot([recreated]),
    snapshot([edited])
  );
  assert.deepEqual(history.present.asset_placements, [edited]);
  commitEditorHistoryMove(history, "undo", history.past.at(-1));
  assert.deepEqual(history.present.asset_placements, [recreated]);
});

test("multiple captions paste as one timing-preserving group", () => {
  const cues = [
    { id: 3, start: 2, end: 3, text: "first" },
    { id: 4, start: 4, end: 6, text: "second" },
    { id: 5, start: 7.5, end: 8, text: "third" },
  ];

  assert.deepEqual(
    pasteCaptionGroup(cues, 20, 10).map(({ id, start, end }) => ({ id, start, end })),
    [
      { id: null, start: 10, end: 11 },
      { id: null, start: 12, end: 14 },
      { id: null, start: 15.5, end: 16 },
    ]
  );
  assert.deepEqual(
    pasteCaptionGroup(cues, 20, 0, true).map(({ start, end }) => ({ start, end })),
    [
      { start: 2.5, end: 3.5 },
      { start: 4.5, end: 6.5 },
      { start: 8, end: 8.5 },
    ]
  );
});

test("caption group shifts to remain within project bounds without changing cue durations", () => {
  const cues = [
    { id: 1, start: 1, end: 2, text: "one" },
    { id: 2, start: 3, end: 5, text: "two" },
  ];

  assert.deepEqual(
    pasteCaptionGroup(cues, 10, 9).map(({ start, end }) => ({ start, end })),
    [
      { start: 6, end: 7 },
      { start: 8, end: 10 },
    ]
  );
  assert.deepEqual(
    pasteCaptionGroup(cues, 10, -3).map(({ start, end }) => ({ start, end })),
    [
      { start: 0, end: 1 },
      { start: 2, end: 4 },
    ]
  );
});
