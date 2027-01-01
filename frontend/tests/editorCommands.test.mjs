import assert from "node:assert/strict";
import test from "node:test";
import {
  insertionTime,
  partitionEditorSelection,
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
