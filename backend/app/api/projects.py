from __future__ import annotations

import asyncio
import mimetypes
import uuid
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import ValidationError

from .. import db
from ..config import settings
from ..models import (
    CaptionCue,
    CaptionCueTrackUpdateRequest,
    DEFAULT_PROMPT,
    OutputDimensionsRequest,
    ProposalActionResponse,
    ProcessProjectRequest,
    ProjectDetailResponse,
    ProjectModel,
    ReanalyzeRequest,
    YouTubeProjectRequest,
    TimelineRestoreRequest,
    TimelineRestoreResponse,
    SkippedAssetPlacement,
    AnalysisSettingsRequest,
    _validate_output_dimensions,
    _validate_transcription_options,
)
from ..services.assets import store_project_asset
from ..services.ingest import ALLOWED_EXTENSIONS
from ..services.pipeline import run_processing_pipeline, run_reanalyze_pipeline


router = APIRouter(prefix="/api/projects", tags=["projects"])


async def _store_initial_assets(project_id: str, files: list[UploadFile]) -> None:
    created = []
    completed = False
    try:
        for upload in files:
            created.append(await store_project_asset(project_id, upload))
        completed = True
    finally:
        if not completed:
            for asset in created:
                db.delete_project_asset(project_id, asset.id)
                Path(asset.path).unlink(missing_ok=True)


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
    overlap_threshold: float = Form(default=0.75),
    transcription_mode: Literal["auto", "specified", "off"] = Form(default="auto"),
    transcription_language: str | None = Form(default=None),
    captions_enabled: bool = Form(default=True),
    output_width: int = Form(default=1080),
    output_height: int = Form(default=1920),
    supplemental_files: list[UploadFile] | None = File(default=None),
) -> dict:
    try:
        _validate_transcription_options(transcription_mode, transcription_language)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    try:
        _validate_output_dimensions(output_width, output_height)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not 0.35 <= overlap_threshold <= 0.95:
        raise HTTPException(
            status_code=422,
            detail="overlap_threshold must be between 0.35 and 0.95.",
        )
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

    try:
        project = db.create_project({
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
            "overlap_threshold": overlap_threshold,
            "transcription_mode": transcription_mode,
            "transcription_language": transcription_language,
            "captions_enabled": captions_enabled,
            "output_width": output_width,
            "output_height": output_height,
        })
        await _store_initial_assets(project_id, supplemental_files or [])
    except (ValueError, RuntimeError, OSError) as exc:
        db.delete_project(project_id)
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    job_id = uuid.uuid4().hex[:12]
    job = db.create_processing_job(
        job_id, project_id, "process", "Upload complete. Starting pipeline..."
    )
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
            "overlap_threshold": payload.overlap_threshold,
            "transcription_mode": payload.transcription_mode,
            "transcription_language": payload.transcription_language,
            "captions_enabled": payload.captions_enabled,
            "output_width": payload.output_width,
            "output_height": payload.output_height,
        }
    )

    job_id = uuid.uuid4().hex[:12]
    job = db.create_processing_job(
        job_id, project_id, "process", "Queued YouTube download..."
    )
    asyncio.create_task(run_processing_pipeline(project_id, job_id))

    return {"project": project, "job": job}


@router.post("/youtube/with-assets")
async def create_youtube_project_with_assets(
    payload_json: str = Form(...),
    supplemental_files: list[UploadFile] | None = File(default=None),
) -> dict:
    try:
        payload = YouTubeProjectRequest.model_validate_json(payload_json)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail="Invalid YouTube project settings.") from exc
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
            "overlap_threshold": payload.overlap_threshold,
            "transcription_mode": payload.transcription_mode,
            "transcription_language": payload.transcription_language,
            "captions_enabled": payload.captions_enabled,
            "output_width": payload.output_width,
            "output_height": payload.output_height,
        }
    )
    try:
        await _store_initial_assets(project_id, supplemental_files or [])
    except (ValueError, RuntimeError, OSError) as exc:
        db.delete_project(project_id)
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    job_id = uuid.uuid4().hex[:12]
    job = db.create_processing_job(
        job_id, project_id, "process", "Queued YouTube download..."
    )
    asyncio.create_task(run_processing_pipeline(project_id, job_id))
    return {"project": project, "job": job}


@router.post("/{project_id}/process")
async def process_existing_project(project_id: str, payload: ProcessProjectRequest) -> dict:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")

    mode = payload.transcription_mode or project.transcription_mode
    language = (
        payload.transcription_language
        if payload.transcription_language is not None
        else project.transcription_language
    )
    if mode != "specified":
        language = None
    try:
        _validate_transcription_options(mode, language)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if payload.force_retranscribe and mode == "off":
        raise HTTPException(
            status_code=422,
            detail="force_retranscribe cannot be used when transcription is off.",
        )

    job_id = uuid.uuid4().hex[:12]
    try:
        job = db.create_processing_job(
            job_id,
            project_id,
            "process",
            "Restarting project processing...",
            force_retranscribe=payload.force_retranscribe,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    updated = db.update_project(
        project_id,
        transcription_mode=mode,
        transcription_language=language,
        captions_enabled=(
            project.captions_enabled
            if payload.captions_enabled is None
            else payload.captions_enabled
        ),
        status="queued",
        transcription_status="pending",
        highlight_analysis_status="pending",
    )
    asyncio.create_task(run_processing_pipeline(project_id, job_id))
    return {"project": updated, "job": job}


@router.get("/{project_id}", response_model=ProjectDetailResponse)
async def get_project_detail(project_id: str) -> ProjectDetailResponse:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    clips = db.list_clips(project_id)
    transcript = db.get_transcript(project_id)
    caption_cues = db.ensure_caption_cues_from_transcript(project_id, transcript)
    latest_job = db.get_latest_job_for_project(project_id)
    return ProjectDetailResponse(
        project=project,
        clips=clips,
        transcript=transcript,
        caption_cues=caption_cues,
        latest_job=latest_job,
        ai_proposals=db.list_ai_proposals(project_id),
        assets=db.list_project_assets(project_id),
        asset_placements=db.list_asset_placements(project_id),
    )


@router.post("/{project_id}/timeline/restore", response_model=TimelineRestoreResponse)
async def restore_project_timeline(project_id: str, payload: TimelineRestoreRequest) -> TimelineRestoreResponse:
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        _, _, _, skipped = db.restore_project_timeline(
            project_id,
            payload.clips,
            payload.caption_cues,
            payload.placements,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    project = db.get_project(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found.")
    transcript = db.get_transcript(project_id)
    latest_job = db.get_latest_job_for_project(project_id)
    detail = ProjectDetailResponse(
        project=project,
        clips=db.list_clips(project_id),
        transcript=transcript,
        caption_cues=db.list_caption_cues(project_id),
        latest_job=latest_job,
        ai_proposals=db.list_ai_proposals(project_id),
        assets=db.list_project_assets(project_id),
        asset_placements=db.list_asset_placements(project_id),
    )
    return TimelineRestoreResponse(
        detail=detail,
        skipped_asset_placements=[
            SkippedAssetPlacement(**item) for item in skipped
        ],
    )


@router.post(
    "/{project_id}/proposals/{proposal_id}/apply",
    response_model=ProposalActionResponse,
)
async def apply_project_proposal(project_id: str, proposal_id: str) -> ProposalActionResponse:
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        proposal, clips = db.apply_ai_proposal(project_id, proposal_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ProposalActionResponse(proposal=proposal, clips=clips)


@router.post(
    "/{project_id}/proposals/{proposal_id}/discard",
    response_model=ProposalActionResponse,
)
async def discard_project_proposal(project_id: str, proposal_id: str) -> ProposalActionResponse:
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        proposal = db.discard_ai_proposal(project_id, proposal_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ProposalActionResponse(proposal=proposal, clips=db.list_clips(project_id))


@router.post(
    "/{project_id}/proposals/{proposal_id}/undo",
    response_model=ProposalActionResponse,
)
async def undo_project_proposal(project_id: str, proposal_id: str) -> ProposalActionResponse:
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        proposal, clips = db.undo_ai_proposal(project_id, proposal_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ProposalActionResponse(proposal=proposal, clips=clips)


@router.put("/{project_id}/captions", response_model=list[CaptionCue])
async def update_project_captions(
    project_id: str, payload: CaptionCueTrackUpdateRequest
) -> list[CaptionCue]:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    if project.duration > 0 and any(cue.end > project.duration for cue in payload.cues):
        raise HTTPException(status_code=422, detail="Caption cues must fit within the source duration.")
    try:
        return db.replace_caption_cues(project_id, payload.cues)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.patch("/{project_id}/analysis-settings", response_model=ProjectModel)
async def update_analysis_settings(
    project_id: str, payload: AnalysisSettingsRequest
) -> ProjectModel:
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    project = db.update_project(
        project_id,
        analysis_mode=payload.analysis_mode,
        frame_interval_seconds=payload.frame_interval_seconds,
        frame_max_count=payload.frame_max_count,
    )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


@router.patch("/{project_id}/output-dimensions", response_model=ProjectModel)
async def update_output_dimensions(
    project_id: str, payload: OutputDimensionsRequest
) -> ProjectModel:
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    project = db.update_project(
        project_id,
        output_width=payload.output_width,
        output_height=payload.output_height,
    )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


@router.patch("/{project_id}/caption-visibility", response_model=ProjectModel)
async def update_caption_visibility(project_id: str, payload: dict[str, bool]) -> ProjectModel:
    if "captions_enabled" not in payload:
        raise HTTPException(status_code=422, detail="captions_enabled is required.")
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="Project not found.")
    project = db.update_project(project_id, captions_enabled=bool(payload["captions_enabled"]))
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    return project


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
        overlap_threshold=payload.overlap_threshold,
    )
    job_id = uuid.uuid4().hex[:12]
    try:
        job = db.create_processing_job(
            job_id, project_id, "reanalyze", "Starting highlight re-analysis..."
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    asyncio.create_task(run_reanalyze_pipeline(project_id, job_id))
    return {"project": updated, "job": job}


@router.delete("/{project_id}")
async def delete_project(project_id: str) -> dict:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    clips = db.list_clips(project_id)
    assets = db.list_project_assets(project_id)

    for p in (project.video_path, project.audio_path):
        if p:
            Path(p).unlink(missing_ok=True)
    asset_dir = (settings.assets_dir / project_id).resolve()
    for asset in assets:
        asset_path = Path(asset.path).resolve()
        if asset_dir in asset_path.parents:
            asset_path.unlink(missing_ok=True)
    for c in clips:
        if c.export_path:
            Path(c.export_path).unlink(missing_ok=True)
        (settings.subtitles_dir / f"{c.id}.ass").unlink(missing_ok=True)

    db.delete_project(project_id)
    return {"deleted": True}
