from __future__ import annotations

import asyncio
import os
import uuid

from fastapi import APIRouter, HTTPException

from .. import db
from ..config import settings
from ..models import ExportRequest
from ..services.pipeline import run_export_pipeline


router = APIRouter(tags=["exports"])


@router.post("/api/projects/{project_id}/export")
async def start_export(project_id: str, payload: ExportRequest | None = None) -> dict:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")

    clip_ids = payload.clip_ids if payload else None
    job_id = uuid.uuid4().hex[:12]
    job = db.create_job(job_id, project_id, "export", "Queued MP4 export...")
    asyncio.create_task(run_export_pipeline(project_id, job_id, clip_ids))
    return {"job": job}


@router.post("/api/exports/open-folder")
async def open_exports_folder() -> dict:
    settings.ensure_dirs()
    folder = str(settings.exports_dir.resolve())
    try:
        if os.name == "nt":
            os.startfile(folder)  # type: ignore[attr-defined]
    except Exception:
        pass
    return {"path": folder}
