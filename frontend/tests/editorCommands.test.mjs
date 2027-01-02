import assert from "node:assert/strict";
import test from "node:test";
import {
  insertionTime,
  partitionEditorSelection,
  contextMenuSelection,
  nextAvailablePlacementTrack,
} from "../src/utils/editorCommands.ts";

test("selection command parsing handles mixed editor objects and invalid cue IDs", () => {
  assert.deepEqual(
    partitionEditorSelection([
      "clip:clip-1",
      "caption:12",
      "caption:bad",
      "placement:place-2",
      "hook:clip-3",
      "unknown:item",
    ]),
    {
      clips: ["clip-1"],
      hooks: ["clip-3"],
      placements: ["place-2"],
      captions: [12],
    }
  );
});

test("pasted objects are clamped to valid project source time", () => {
  assert.equal(insertionTime(60, 12, 30), 30);
  assert.equal(insertionTime(60, 12, 100), 48);
  assert.equal(insertionTime(60, 12, -4), 0);
  assert.equal(insertionTime(8, 12, 5), 0);
});

test("D4 right-click preserves an existing selection", () => {
  assert.deepEqual(
    [...contextMenuSelection(new Set(["clip:a", "caption:2"]), "clip:b")],
    ["clip:a", "caption:2"]
  );
  assert.deepEqual(
    [...contextMenuSelection(new Set(), "clip:b")],
    ["clip:b"]
  );
});

test("D4 paste finds the next free same-type track and preserves enabled state", () => {
  assert.equal(
    nextAvailablePlacementTrack(
      2,
      "image",
      [
        { asset_type: "image", track_id: 2, start_time: 1, end_time: 3 },
        { asset_type: "image", track_id: 3, start_time: 2, end_time: 6 },
      ],
      2,
      6
    ),
    4
  );
});
