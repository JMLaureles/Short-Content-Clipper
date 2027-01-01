export const ASSET_DRAG_TYPE = "application/x-content-clipper-asset";
export const ASSET_AUDIO_DRAG_TYPE = `${ASSET_DRAG_TYPE}-audio`;
export const ASSET_FOOTAGE_DRAG_TYPE = `${ASSET_DRAG_TYPE}-footage`;
export const ASSET_IMAGE_DRAG_TYPE = `${ASSET_DRAG_TYPE}-image`;

export type DraggedAssetType = "footage" | "image" | "audio";

export function draggedAssetType(types: Iterable<string>): DraggedAssetType | null {
  const availableTypes = new Set(types);
  if (availableTypes.has(ASSET_AUDIO_DRAG_TYPE)) return "audio";
  if (availableTypes.has(ASSET_IMAGE_DRAG_TYPE)) return "image";
  if (availableTypes.has(ASSET_FOOTAGE_DRAG_TYPE)) return "footage";
  return null;
}

export interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function getDraggedAssetId(dataTransfer: DataTransfer): string | null {
  const assetId = dataTransfer.getData(ASSET_DRAG_TYPE).trim();
  return assetId || null;
}

export function timelineTimeAtClientX(
  clientX: number,
  bounds: Pick<Bounds, "left" | "width">,
  duration: number
): number {
  if (bounds.width <= 0 || duration <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width));
  return ratio * duration;
}

export function normalizedCanvasPoint(
  clientX: number,
  clientY: number,
  bounds: Bounds
): { x: number; y: number } {
  if (bounds.width <= 0 || bounds.height <= 0) return { x: 0.5, y: 0.5 };
  return {
    x: Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height)),
  };
}
