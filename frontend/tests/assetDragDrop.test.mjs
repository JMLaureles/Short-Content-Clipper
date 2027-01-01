import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSET_AUDIO_DRAG_TYPE,
  ASSET_IMAGE_DRAG_TYPE,
  draggedAssetType,
  normalizedCanvasPoint,
  timelineTimeAtClientX,
} from "../src/utils/assetDragDrop.ts";

test("timeline drops map scrolled track bounds to clamped source time", () => {
  assert.equal(timelineTimeAtClientX(350, { left: 100, width: 500 }, 40), 20);
  assert.equal(timelineTimeAtClientX(50, { left: 100, width: 500 }, 40), 0);
  assert.equal(timelineTimeAtClientX(700, { left: 100, width: 500 }, 40), 40);
  assert.equal(timelineTimeAtClientX(350, { left: 100, width: 0 }, 40), 0);
});

test("drag type metadata distinguishes assets for target validation", () => {
  assert.equal(draggedAssetType([ASSET_AUDIO_DRAG_TYPE]), "audio");
  assert.equal(draggedAssetType([ASSET_IMAGE_DRAG_TYPE]), "image");
  assert.equal(draggedAssetType(["application/x-content-clipper-asset"]), null);
});

test("canvas drops use output-canvas-local normalized coordinates", () => {
  assert.deepEqual(
    normalizedCanvasPoint(200, 250, { left: 100, top: 50, width: 200, height: 400 }),
    { x: 0.5, y: 0.5 }
  );
  assert.deepEqual(
    normalizedCanvasPoint(500, 0, { left: 100, top: 50, width: 200, height: 400 }),
    { x: 1, y: 0 }
  );
});
