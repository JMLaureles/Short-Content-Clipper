from __future__ import annotations

import asyncio
import mimetypes
import uuid
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from .. import db
from ..config import settings
from ..models import (
    DEFAULT_PROMPT,
    ProjectDetailResponse,
    ProjectModel,
    ReanalyzeRequest,
    YouTubeProjectRequest,
)
from ..services.ingest import ALLOWED_EXTENSIONS
from ..services.pipeline import run_processing_pipeline, run_reanalyze_pipeline


router = APIRouter(prefix="/api/projects", tags=["projects"])


@router.get("", response_model=list[ProjectModel])
async def get_projects() -> list[ProjectModel]:
    return db.list_projects()


@router.post("/upload")
async def create_project_from_upload(
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    prompt: str = Form(default=DEFAULT_PROMPT),
    provider: Literal["ollama", "gemini"] = Form(default="ollama"),
    model: str | None = Form(default=None),
    mode: Literal["multi", "single"] = Form(default="multi"),
    min_duration: float = Form(default=25.0),
    max_duration: float = Form(default=60.0),
    max_clips: int = Form(default=5),
) -> dict:
    original_name = file.filename or "video.mp4"
    ext = Path(original_name).suffix.lower() or ".mp4"
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    project_id = uuid.uuid4().hex[:12]
    dest = settings.uploads_dir / f"{project_id}{ext}"
    settings.ensure_dirs()

    with dest.open("wb") as out:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)

    resolved_model = model or (settings.gemini_model if provider == "gemini" else settings.ollama_model)
    project_title = (title or Path(original_name).stem or "Uploaded Video").strip()

    project = db.create_project(
        {
            "id": project_id,
            "title": project_title,
            "source_type": "upload",
            "video_path": str(dest),
            "status": "queued",
            "prompt": prompt.strip() or DEFAULT_PROMPT,
            "provider": provider,
            "model": resolved_model,
            "mode": mode,
            "min_duration": max(5.0, float(min_duration)),
            "max_duration": max(10.0, float(max_duration)),
            "max_clips": max(1, min(15, int(max_clips))),
        }
    )

    job_id = uuid.uuid4().hex[:12]
    job = db.create_job(job_id, project_id, "process", "Upload complete. Starting pipeline...")
    asyncio.create_task(run_processing_pipeline(project_id, job_id))

    return {"project": project, "job": job}


@router.post("/youtube")
async def create_project_from_youtube(payload: YouTubeProjectRequest) -> dict:
    url = payload.url.strip()
    if not (url.startswith("http://") or url.startswith("https://")):
        raise HTTPException(status_code=400, detail="Please enter a valid YouTube URL.")

    project_id = uuid.uuid4().hex[:12]
    resolved_model = payload.model or (
        settings.gemini_model if payload.provider == "gemini" else settings.ollama_model
    )
    project = db.create_project(
        {
            "id": project_id,
            "title": (payload.title or "YouTube Video").strip(),
            "source_type": "youtube",
            "source_url": url,
            "video_path": None,
            "status": "queued",
            "prompt": payload.prompt.strip() or DEFAULT_PROMPT,
            "provider": payload.provider,
            "model": resolved_model,
            "mode": payload.mode,
            "min_duration": payload.min_duration,
            "max_duration": payload.max_duration,
            "max_clips": payload.max_clips,
        }
    )

    job_id = uuid.uuid4().hex[:12]
    job = db.create_job(job_id, project_id, "process", "Queued YouTube download...")
    asyncio.create_task(run_processing_pipeline(project_id, job_id))

    return {"project": project, "job": job}


@router.get("/{project_id}", response_model=ProjectDetailResponse)
async def get_project_detail(project_id: str) -> ProjectDetailResponse:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    clips = db.list_clips(project_id)
    transcript = db.get_transcript(project_id)
    latest_job = db.get_latest_job_for_project(project_id)
    return ProjectDetailResponse(
        project=project,
        clips=clips,
        transcript=transcript,
        latest_job=latest_job,
    )


@router.get("/{project_id}/video")
async def stream_project_video(project_id: str):
    project = db.get_project(project_id)
    if not project or not project.video_path:
        raise HTTPException(status_code=404, detail="Video not found.")
    path = Path(project.video_path)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Video file missing on disk.")
    media_type, _ = mimetypes.guess_type(str(path))
    return FileResponse(str(path), media_type=media_type or "video/mp4")


@router.post("/{project_id}/reanalyze")
async def reanalyze_project(project_id: str, payload: ReanalyzeRequest) -> dict:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    resolved_model = payload.model or (
        settings.gemini_model if payload.provider == "gemini" else settings.ollama_model
    )
    updated = db.update_project(
        project_id,
        prompt=payload.prompt.strip() or DEFAULT_PROMPT,
        provider=payload.provider,
        model=resolved_model,
        mode=payload.mode,
        min_duration=payload.min_duration,
        max_duration=payload.max_duration,
        max_clips=payload.max_clips,
    )
    job_id = uuid.uuid4().hex[:12]
    job = db.create_job(job_id, project_id, "reanalyze", "Starting highlight re-analysis...")
    asyncio.create_task(run_reanalyze_pipeline(project_id, job_id))
    return {"project": updated, "job": job}


@router.delete("/{project_id}")
async def delete_project(project_id: str) -> dict:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    clips = db.list_clips(project_id)

    for p in (project.video_path, project.audio_path):
        if p:
            Path(p).unlink(missing_ok=True)
    for c in clips:
        if c.export_path:
            Path(c.export_path).unlink(missing_ok=True)
        (settings.subtitles_dir / f"{c.id}.ass").unlink(missing_ok=True)

    db.delete_project(project_id)
    return {"deleted": True}
