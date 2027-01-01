import assert from "node:assert/strict";
import test from "node:test";
import {
  getHookTransformOverride,
  hookTransformOverridesReducer,
  initialHookTransformOverridesState,
} from "../src/utils/hookTransformOverrides.ts";

function reduce(state, action) {
  return hookTransformOverridesReducer(state, action);
}

test("failed hook transforms survive clip switches and clear after a successful retry", () => {
  let state = initialHookTransformOverridesState;
  state = reduce(state, {
    type: "update",
    clipId: "clip-a",
    patch: { hook_canvas_x: 0.42, hook_canvas_y: 0.31 },
  });
  state = reduce(state, {
    type: "save-started",
    clipId: "clip-a",
    version: 1,
    patch: { hook_canvas_x: 0.42, hook_canvas_y: 0.31 },
  });
  state = reduce(state, { type: "save-failed", clipId: "clip-a", version: 1 });

  assert.deepEqual(state.saveStates["clip-a"], "failed");
  assert.equal(getHookTransformOverride(state, "clip-b"), null);
  assert.deepEqual(getHookTransformOverride(state, "clip-a"), {
    hook_canvas_x: 0.42,
    hook_canvas_y: 0.31,
  });

  state = reduce(state, {
    type: "update",
    clipId: "clip-b",
    patch: { hook_canvas_x: 0.7 },
  });
  assert.deepEqual(getHookTransformOverride(state, "clip-b"), { hook_canvas_x: 0.7 });
  assert.deepEqual(getHookTransformOverride(state, "clip-a"), {
    hook_canvas_x: 0.42,
    hook_canvas_y: 0.31,
  });

  state = reduce(state, {
    type: "save-started",
    clipId: "clip-a",
    version: 2,
    patch: { hook_canvas_x: 0.42, hook_canvas_y: 0.31 },
  });
  state = reduce(state, { type: "save-succeeded", clipId: "clip-a", version: 2 });

  assert.equal(getHookTransformOverride(state, "clip-a"), null);
  assert.deepEqual(getHookTransformOverride(state, "clip-b"), { hook_canvas_x: 0.7 });
});

test("a stale hook save completion cannot clear a newer transform", () => {
  let state = initialHookTransformOverridesState;
  state = reduce(state, {
    type: "save-started",
    clipId: "clip-a",
    version: 10,
    patch: { hook_canvas_x: 0.25 },
  });
  state = reduce(state, {
    type: "save-started",
    clipId: "clip-a",
    version: 11,
    patch: { hook_canvas_x: 0.55 },
  });

  const afterStaleSuccess = reduce(state, {
    type: "save-succeeded",
    clipId: "clip-a",
    version: 10,
  });
  const afterStaleFailure = reduce(afterStaleSuccess, {
    type: "save-failed",
    clipId: "clip-a",
    version: 10,
  });
  assert.equal(afterStaleSuccess, state);
  assert.equal(afterStaleFailure, state);
  assert.deepEqual(getHookTransformOverride(afterStaleFailure, "clip-a"), {
    hook_canvas_x: 0.55,
  });

  state = reduce(afterStaleFailure, {
    type: "save-succeeded",
    clipId: "clip-a",
    version: 11,
  });
  assert.equal(getHookTransformOverride(state, "clip-a"), null);
});

test("removing a clip clears its hook override and ignores later save completions", () => {
  let state = reduce(initialHookTransformOverridesState, {
    type: "save-started",
    clipId: "clip-a",
    version: 3,
    patch: { hook_canvas_x: 0.4 },
  });
  state = reduce(state, { type: "save-failed", clipId: "clip-a", version: 3 });
  state = reduce(state, { type: "retain-clips", clipIds: ["clip-b"] });

  assert.equal(getHookTransformOverride(state, "clip-a"), null);
  assert.deepEqual(state.saveVersions, {});
  assert.equal(
    reduce(state, { type: "save-succeeded", clipId: "clip-a", version: 3 }),
    state
  );
});
