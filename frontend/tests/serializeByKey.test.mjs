import assert from "node:assert/strict";
import test from "node:test";
import { retainActivePlacementOverrides } from "../src/utils/placementOverrides.ts";
import { selectionAfterClick, selectionForPointerDown } from "../src/utils/selection.ts";
import { serializeByKey } from "../src/utils/serializeByKey.ts";

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("same-key updates wait for older persistence and leave the newest value stored", async () => {
  const queues = new Map();
  const first = deferred();
  const started = deferred();
  const writes = [];
  const save = (value) =>
    serializeByKey(queues, "placement:one", async () => {
      writes.push(`start:${value}`);
      if (value === "old") started.resolve();
      if (value === "old") await first.promise;
      writes.push(`finish:${value}`);
      return value;
    });

  const oldSave = save("old");
  const newSave = save("new");
  await started.promise;
  assert.deepEqual(writes, ["start:old"]);

  first.resolve();
  assert.equal(await oldSave, "old");
  assert.equal(await newSave, "new");
  assert.deepEqual(writes, ["start:old", "finish:old", "start:new", "finish:new"]);
});

test("hook updates for one clip are serialized even when the older write is slow", async () => {
  const queues = new Map();
  const older = deferred();
  const started = deferred();
  const persisted = [];
  const update = (transform) =>
    serializeByKey(queues, "clip-one", async () => {
      if (transform === "older") {
        started.resolve();
        await older.promise;
      }
      persisted.push(transform);
    });

  const first = update("older");
  const second = update("newer");
  await started.promise;
  assert.deepEqual(persisted, []);
  older.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(persisted, ["older", "newer"]);
});

test("a failed save does not block the next save or an unrelated object", async () => {
  const queues = new Map();
  const first = deferred();
  const writes = [];
  const failedSave = serializeByKey(queues, "hook:one", async () => {
    await first.promise;
    writes.push("failed");
    throw new Error("save failed");
  });
  const nextSave = serializeByKey(queues, "hook:one", async () => {
    writes.push("next");
    return "saved";
  });
  const otherSave = serializeByKey(queues, "hook:two", async () => {
    writes.push("other");
  });

  await otherSave;
  assert.deepEqual(writes, ["other"]);
  first.resolve();
  await assert.rejects(failedSave, /save failed/);
  assert.equal(await nextSave, "saved");
  assert.deepEqual(writes, ["other", "failed", "next"]);
});

test("updating another placement retains failed local transforms until removal", () => {
  const failedTransform = { canvas_x: 0.42, canvas_y: 0.31 };
  const overrides = {
    first: failedTransform,
    second: { canvas_x: 0.6, canvas_y: 0.2 },
  };

  const afterOtherPlacementChanges = retainActivePlacementOverrides(overrides, ["first", "second"]);
  assert.deepEqual(afterOtherPlacementChanges.first, failedTransform);
  assert.deepEqual(afterOtherPlacementChanges.second, overrides.second);
  assert.deepEqual(retainActivePlacementOverrides(afterOtherPlacementChanges, ["second"]), {
    second: overrides.second,
  });
});

test("canvas and timeline use the same replace and Shift-additive selection rules", () => {
  const current = new Set(["placement:first"]);
  assert.deepEqual(
    selectionAfterClick(current, "hook:clip", true),
    new Set(["placement:first", "hook:clip"])
  );
  assert.deepEqual(
    selectionAfterClick(current, "hook:clip", false),
    new Set(["hook:clip"])
  );
  assert.equal(
    selectionForPointerDown(current, "placement:first", false),
    current,
    "dragging an already-selected object preserves a multi-selection"
  );
  assert.deepEqual(
    selectionForPointerDown(current, "hook:clip", true),
    new Set(["placement:first", "hook:clip"])
  );
  assert.deepEqual(
    selectionForPointerDown(current, "hook:clip", false),
    new Set(["hook:clip"])
  );
});
