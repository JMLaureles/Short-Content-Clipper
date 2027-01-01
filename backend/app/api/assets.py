from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import ValidationError

from .. import db
from ..config import settings
from ..models import (
    AssetPlacementCreateRequest,
    AssetPlacementModel,
    AssetPlacementUpdateRequest,
    ProjectAssetModel,
    ProjectAssetUpdateRequest,
)
from ..services.assets import store_project_asset


router = APIRouter(prefix="/api/projects", tags=["assets"])


def _validate_asset_path(asset: ProjectAssetModel) -> Path:
    asset_path = Path(asset.path).resolve()
    project_asset_dir = (settings.assets_dir / asset.project_id).resolve()
    if project_asset_dir not in asset_path.parents or not asset_path.is_file():
        raise HTTPException(status_code=404, detail="Asset file is missing.")
    return asset_path


def _validate_placement(
    payload: AssetPlacementCreateRequest,
    project_duration: float,
    asset: ProjectAssetModel,
) -> None:
    if payload.end_time > project_duration:
        raise HTTPException(status_code=422, detail="Asset placement must fit within the source timeline.")
    placement_duration = payload.end_time - payload.start_time
    if asset.asset_type != "image" and payload.asset_start_time + placement_duration > asset.duration + 0.05:
        raise HTTPException(status_code=422, detail="Asset placement exceeds the uploaded media duration.")


@router.post("/{project_id}/assets", response_model=list[ProjectAssetModel])
async def upload_project_assets(
    project_id: str, files: list[UploadFile] = File(...)
) -> list[ProjectAssetModel]:
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    if not files:
        raise HTTPException(status_code=422, detail="Choose at least one asset to upload.")

    assets: list[ProjectAssetModel] = []
    for upload in files:
        try:
            assets.append(await store_project_asset(project_id, upload))
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    return assets


@router.get("/{project_id}/assets/{asset_id}/file")
async def get_project_asset_file(project_id: str, asset_id: str):
    asset = db.get_project_asset(asset_id)
    if not asset or asset.project_id != project_id:
        raise HTTPException(status_code=404, detail="Asset not found.")
    path = _validate_asset_path(asset)
    return FileResponse(path, media_type=asset.mime_type, filename=asset.filename)


@router.patch("/{project_id}/assets/{asset_id}", response_model=ProjectAssetModel)
async def update_project_asset(
    project_id: str, asset_id: str, payload: ProjectAssetUpdateRequest
) -> ProjectAssetModel:
    asset = db.get_project_asset(asset_id)
    if not asset or asset.project_id != project_id:
        raise HTTPException(status_code=404, detail="Asset not found.")
    updated = db.update_project_asset(asset_id, description=payload.description.strip())
    if not updated:
        raise HTTPException(status_code=404, detail="Asset not found.")
    return updated


@router.delete("/{project_id}/assets/{asset_id}")
async def delete_project_asset(project_id: str, asset_id: str) -> dict:
    asset = db.get_project_asset(asset_id)
    if not asset or asset.project_id != project_id:
        raise HTTPException(status_code=404, detail="Asset not found.")
    path = _validate_asset_path(asset)
    if not db.delete_project_asset(project_id, asset_id):
        raise HTTPException(status_code=404, detail="Asset not found.")
    path.unlink(missing_ok=True)
    return {"deleted": True}


@router.post(
    "/{project_id}/asset-placements",
    response_model=AssetPlacementModel,
)
async def create_project_asset_placement(
    project_id: str, payload: AssetPlacementCreateRequest
) -> AssetPlacementModel:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    asset = db.get_project_asset(payload.asset_id)
    if not asset or asset.project_id != project_id:
        raise HTTPException(status_code=404, detail="Asset not found in this project.")
    _validate_placement(payload, project.duration, asset)
    try:
        return db.create_asset_placement(
            project_id,
            asset.id,
            payload.model_dump(exclude={"asset_id"}),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.patch(
    "/{project_id}/asset-placements/{placement_id}",
    response_model=AssetPlacementModel,
)
async def update_project_asset_placement(
    project_id: str,
    placement_id: str,
    payload: AssetPlacementUpdateRequest,
) -> AssetPlacementModel:
    project = db.get_project(project_id)
    placement = db.get_asset_placement(placement_id, project_id)
    if not project or not placement:
        raise HTTPException(status_code=404, detail="Asset placement not found.")
    changes = payload.model_dump(exclude_unset=True)
    if any(value is None for value in changes.values()):
        raise HTTPException(status_code=422, detail="Placement updates cannot contain null values.")
    try:
        merged = AssetPlacementCreateRequest(
            asset_id=placement.asset_id,
            **{
                **placement.model_dump(
                    exclude={
                        "id",
                        "project_id",
                        "asset_id",
                        "asset_type",
                        "filename",
                        "asset_url",
                        "created_at",
                        "updated_at",
                    }
                ),
                **changes,
            },
        )
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail="Invalid asset placement values.") from exc
    asset = db.get_project_asset(placement.asset_id)
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found.")
    _validate_placement(merged, project.duration, asset)
    try:
        updated = db.update_asset_placement(project_id, placement_id, **changes)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if not updated:
        raise HTTPException(status_code=404, detail="Asset placement not found.")
    return updated


@router.delete("/{project_id}/asset-placements/{placement_id}")
async def delete_project_asset_placement(project_id: str, placement_id: str) -> dict:
    if not db.delete_asset_placement(project_id, placement_id):
        raise HTTPException(status_code=404, detail="Asset placement not found.")
    return {"deleted": True}
