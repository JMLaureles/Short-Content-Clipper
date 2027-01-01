from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from .. import db
from ..models import (
    ClipCreateRequest,
    ClipModel,
    ClipSplitResponse,
    ClipUpdateRequest,
    SplitClipRequest,
    TimeSegment,
)


router = APIRouter(tags=["clips"])


@router.post("/api/projects/{project_id}/clips", response_model=ClipModel)
async def add_manual_clip(project_id: str, payload: ClipCreateRequest) -> ClipModel:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    if payload.end_time <= payload.start_time:
        raise HTTPException(status_code=400, detail="End time must be greater than start time.")
    if payload.id and db.get_clip(payload.id):
        raise HTTPException(status_code=409, detail="Clip ID is already in use.")
    max_dur = project.duration if project.duration > 0 else payload.end_time
    start = max(0.0, min(payload.start_time, max_dur))
    end = max(start + 0.5, min(payload.end_time, max_dur if project.duration > 0 else payload.end_time))

    return db.create_clip(
        project_id,
        {
            "id": payload.id or uuid.uuid4().hex[:12],
            "layer_index": payload.layer_index,
            "title": payload.title.strip() or "Manual Clip",
            "hook_text": payload.hook_text.strip(),
            "start_time": round(start, 2),
            "end_time": round(end, 2),
            "segments": [{"start": round(start, 2), "end": round(end, 2)}],
            "caption_template_id": payload.caption_template_id,
        },
    )


@router.patch("/api/clips/{clip_id}", response_model=ClipModel)
async def update_clip(clip_id: str, payload: ClipUpdateRequest) -> ClipModel:
    existing = db.get_clip(clip_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Clip not found.")

    fields = payload.model_dump(exclude_unset=True)
    if "start_time" in fields or "end_time" in fields:
        new_start = float(fields.get("start_time", existing.start_time))
        new_end = float(fields.get("end_time", existing.end_time))
        if new_end <= new_start + 0.2:
            raise HTTPException(status_code=400, detail="Clip must be at least 0.2 seconds long.")
        fields["start_time"] = round(new_start, 3)
        fields["end_time"] = round(new_end, 3)
        if "segments" not in fields:
            fields["segments"] = [TimeSegment(start=round(new_start, 3), end=round(new_end, 3))]

    updated = db.update_clip(clip_id, **fields)
    if not updated:
        raise HTTPException(status_code=404, detail="Clip not found.")
    return updated


@router.post("/api/clips/{clip_id}/split", response_model=ClipSplitResponse)
async def split_existing_clip(
    clip_id: str, payload: SplitClipRequest
) -> ClipSplitResponse:
    existing = db.get_clip(clip_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Clip not found.")
    try:
        left, right = db.split_clip(existing.project_id, clip_id, payload.split_time)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if existing.export_path:
        Path(existing.export_path).unlink(missing_ok=True)
    return ClipSplitResponse(left=left, right=right)


@router.delete("/api/clips/{clip_id}")
async def delete_clip(clip_id: str) -> dict:
    existing = db.get_clip(clip_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Clip not found.")
    if existing.export_path:
        Path(existing.export_path).unlink(missing_ok=True)
    db.delete_clip(clip_id)
    return {"deleted": True}


@router.get("/api/clips/{clip_id}/download")
async def download_exported_clip(clip_id: str):
    clip = db.get_clip(clip_id)
    if not clip or not clip.export_path:
        raise HTTPException(status_code=404, detail="Exported MP4 not found for this clip.")
    path = Path(clip.export_path)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Exported file missing on disk.")
    safe_title = "".join(ch if ch.isalnum() or ch in (" ", "-", "_") else "" for ch in clip.title).strip()
    filename = f"{safe_title or clip.id}.mp4"
    return FileResponse(str(path), media_type="video/mp4", filename=filename)
