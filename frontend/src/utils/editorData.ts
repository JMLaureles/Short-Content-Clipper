import type { AssetPlacementModel, ProjectDetailResponse } from "../types";

export function addAssetPlacement(
  data: ProjectDetailResponse,
  placement: AssetPlacementModel
): ProjectDetailResponse {
  return {
    ...data,
    asset_placements: [
      ...data.asset_placements.filter((item) => item.id !== placement.id),
      placement,
    ],
  };
}

export function removeAssetPlacement(
  data: ProjectDetailResponse,
  placementId: string
): ProjectDetailResponse {
  return {
    ...data,
    asset_placements: data.asset_placements.filter((item) => item.id !== placementId),
  };
}
