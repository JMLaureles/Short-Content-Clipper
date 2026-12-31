from __future__ import annotations

import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from .. import db
from ..models import (
    AIEditProposal,
    AIEditRequest,
    ClipCreateRequest,
    ClipModel,
    ClipUpdateRequest,
    SocialMetadata,
    SplitClipRequest,
    TimeSegment,
)
from ..services.ai_editor import (
    find_filler_word_ids,
    generate_social_metadata,
    propose_clip_edit,
)


router = APIRouter(tags=["clips"])


@router.post("/api/projects/{project_id}/clips", response_model=ClipModel)
async def add_manual_clip(project_id: str, payload: ClipCreateRequest) -> ClipModel:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    if payload.end_time <= payload.start_time:
        raise HTTPException(status_code=400, detail="End time must be greater than start time.")
    max_dur = project.duration if project.duration > 0 else payload.end_time
    start = max(0.0, min(payload.start_time, max_dur))
    end = max(start + 0.5, min(payload.end_time, max_dur if project.duration > 0 else payload.end_time))

    out_w = max(320, payload.output_width - (payload.output_width % 2))
    out_h = max(320, payload.output_height - (payload.output_height % 2))

    return db.create_clip(
        project_id,
        {
            "id": uuid.uuid4().hex[:12],
            "title": payload.title.strip() or "Manual Clip",
            "hook_text": payload.hook_text.strip(),
            "start_time": round(start, 2),
            "end_time": round(end, 2),
            "segments": [{"start": round(start, 2), "end": round(end, 2)}],
            "caption_template_id": payload.caption_template_id,
            "aspect_preset": payload.aspect_preset,
            "output_width": out_w,
            "output_height": out_h,
        },
    )


@router.patch("/api/clips/{clip_id}", response_model=ClipModel)
async def update_clip(clip_id: str, payload: ClipUpdateRequest) -> ClipModel:
    existing = db.get_clip(clip_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Clip not found.")

    fields = payload.model_dump(exclude_unset=True)
    if "output_width" in fields and fields["output_width"] is not None:
        w = int(fields["output_width"])
        fields["output_width"] = max(320, min(3840, w - (w % 2)))
    if "output_height" in fields and fields["output_height"] is not None:
        h = int(fields["output_height"])
        fields["output_height"] = max(320, min(3840, h - (h % 2)))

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


@router.post("/api/clips/{clip_id}/split")
async def split_clip(clip_id: str, payload: SplitClipRequest) -> dict:
    existing = db.get_clip(clip_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Clip not found.")
    t = round(float(payload.split_time), 3)
    if t <= existing.start_time + 0.5 or t >= existing.end_time - 0.5:
        raise HTTPException(
            status_code=400,
            detail="Playhead must be at least 0.5s inside the clip to split.",
        )

    left = db.update_clip(
        clip_id,
        end_time=t,
        segments=[TimeSegment(start=existing.start_time, end=t)],
    )
    right = db.create_clip(
        existing.project_id,
        {
            "id": uuid.uuid4().hex[:12],
            "title": f"{existing.title} (Part 2)",
            "hook_text": existing.hook_text,
            "reason": existing.reason,
            "score": existing.score,
            "start_time": t,
            "end_time": existing.end_time,
            "segments": [{"start": t, "end": existing.end_time}],
            "enabled": existing.enabled,
            "aspect_preset": existing.aspect_preset,
            "output_width": existing.output_width,
            "output_height": existing.output_height,
            "crop_mode": existing.crop_mode,
            "crop_x": existing.crop_x,
            "crop_y": existing.crop_y,
            "caption_template_id": existing.caption_template_id,
            "caption_scale": existing.caption_scale,
            "caption_y_pct": existing.caption_y_pct,
            "caption_overrides": existing.caption_overrides.model_dump(),
            "hook_enabled": existing.hook_enabled,
            "hook_duration": existing.hook_duration,
            "auto_trim_pauses": existing.auto_trim_pauses,
            "pause_threshold": existing.pause_threshold,
        },
    )
    return {"left": left, "right": right}


@router.post("/api/clips/{clip_id}/clean-fillers")
async def clean_fillers(clip_id: str) -> dict:
    clip = db.get_clip(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    transcript = db.get_transcript(clip.project_id)
    words = transcript.words if transcript else []
    ids = find_filler_word_ids(clip, words)
    return {"hide_word_ids": ids, "count": len(ids)}


@router.post("/api/clips/{clip_id}/ai-edit", response_model=AIEditProposal)
async def ai_edit_clip(clip_id: str, payload: AIEditRequest) -> AIEditProposal:
    clip = db.get_clip(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    project = db.get_project(clip.project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    if not payload.instruction.strip():
        raise HTTPException(status_code=400, detail="Please enter an editing instruction.")
    transcript = db.get_transcript(clip.project_id)
    words = transcript.words if transcript else []
    try:
        return await propose_clip_edit(
            project=project,
            clip=clip,
            transcript_words=words,
            instruction=payload.instruction,
            provider=payload.provider,
            model=payload.model,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/api/clips/{clip_id}/social-meta", response_model=SocialMetadata)
async def create_social_metadata(clip_id: str) -> SocialMetadata:
    clip = db.get_clip(clip_id)
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found.")
    project = db.get_project(clip.project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    transcript = db.get_transcript(clip.project_id)
    words = transcript.words if transcript else []
    try:
        meta = await generate_social_metadata(project, clip, words)
        db.update_clip(clip_id, social_meta=meta)
        return meta
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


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
