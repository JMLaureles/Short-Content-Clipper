from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from .. import db
from ..models import JobModel
from ..services.events import event_bus


router = APIRouter(prefix="/api/jobs", tags=["jobs"])


@router.get("/{job_id}", response_model=JobModel)
async def get_job_status(job_id: str) -> JobModel:
    job = db.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job


@router.post("/{job_id}/cancel", response_model=JobModel)
async def cancel_job(job_id: str) -> JobModel:
    job = db.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    if job.kind not in ("process", "reanalyze"):
        raise HTTPException(status_code=409, detail="Only processing jobs can be cancelled.")
    if job.status in ("completed", "failed", "cancelled"):
        raise HTTPException(status_code=409, detail="Job is already terminal.")
    updated = db.request_job_cancellation(job_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Job not found.")
    return updated


@router.get("/{job_id}/events")
async def stream_job_events(job_id: str):
    job = db.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")

    async def event_generator():
        q = event_bus.subscribe(job_id)
        try:
            # Always send current DB snapshot immediately
            yield f"data: {json.dumps(job.model_dump())}\n\n"
            if job.status in ("completed", "failed", "cancelled"):
                return

            while True:
                try:
                    payload = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield f"data: {json.dumps(payload)}\n\n"
                    if payload.get("status") in ("completed", "failed", "cancelled"):
                        return
                except asyncio.TimeoutError:
                    current = db.get_job(job_id)
                    if current:
                        yield f"data: {json.dumps(current.model_dump())}\n\n"
                        if current.status in ("completed", "failed", "cancelled"):
                            return
                    else:
                        return
        finally:
            event_bus.unsubscribe(job_id, q)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
