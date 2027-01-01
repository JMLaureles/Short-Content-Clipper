from __future__ import annotations

import asyncio
import uuid
from pathlib import Path

from .. import db
from ..config import settings
from ..models import ClipModel, ProjectModel
from .events import event_bus
from .highlight_detection.base import ClipSuggestion
from .highlight_detection.factory import create_detector
from .ingest import download_youtube_video, probe_media
from .transcription import extract_audio_wav, transcribe_audio
from .video_export import export_clip_mp4


def _emit(
    job_id: str,
    *,
    status: str | None = None,
    stage: str | None = None,
    progress: float | None = None,
    message: str | None = None,
    error: str | None = None,
    result: dict | None = None,
) -> None:
    updated = db.update_job(
        job_id,
        status=status,
        stage=stage,
        progress=progress,
        message=message,
        error=error,
        result=result,
    )
    if updated:
        event_bus.publish(job_id, updated.model_dump())


def _fallback_clips(duration: float, mode: str, max_clips: int, max_duration: float) -> list[ClipSuggestion]:
    """Fallback when transcript is empty/silent so the user still gets editable clips."""
    if duration <= 1.0:
        return []
    seg_len = min(max_duration, duration)
    if mode == "single" or duration <= max_duration * 1.2:
        return [
            ClipSuggestion(
                start=0.0,
                end=round(seg_len, 2),
                title="Opening Highlight",
                hook_text="",
                reason="Created automatically (no speech detected for AI ranking).",
                score=70,
            )
        ]
    clips: list[ClipSuggestion] = []
    count = min(max_clips, max(1, int(duration // seg_len)))
    step = duration / count
    for i in range(count):
        start = round(i * step, 2)
        end = round(min(duration, start + seg_len), 2)
        clips.append(
            ClipSuggestion(
                start=start,
                end=end,
                title=f"Segment {i + 1}",
                hook_text="",
                reason="Created automatically (no speech detected).",
                score=70,
            )
        )
    return clips


def _save_suggestions_as_clips(project_id: str, suggestions: list[ClipSuggestion]) -> list[ClipModel]:
    rows = []
    for s in suggestions:
        rows.append(
            {
                "id": uuid.uuid4().hex[:12],
                "title": s.title,
                "hook_text": s.hook_text,
                "reason": s.reason,
                "score": s.score,
                "start_time": s.start,
                "end_time": s.end,
                "segments": [{"start": s.start, "end": s.end}],
                "enabled": True,
                "crop_mode": "crop",
                "crop_x": 0.0,
                "caption_template_id": "hormozi_pop",
                "caption_overrides": {},
                "hook_enabled": bool(s.hook_text.strip()),
                "hook_duration": 3.0,
            }
        )
    return db.replace_project_clips(project_id, rows)


async def run_processing_pipeline(project_id: str, job_id: str) -> None:
    project = db.get_project(project_id)
    if not project:
        _emit(job_id, status="failed", stage="error", error="Project not found.", message="Project not found.")
        return

    try:
        db.update_project(project_id, status="processing")
        _emit(job_id, status="running", stage="ingest", progress=3, message="Preparing source video...")

        # Stage 1: Ingest (YouTube download if needed + ffprobe)
        if project.source_type == "youtube" and (not project.video_path or not Path(project.video_path).is_file()):
            if not project.source_url:
                raise RuntimeError("Missing YouTube URL.")

            def dl_progress(pct: float, msg: str) -> None:
                _emit(job_id, stage="ingest", progress=3 + pct * 0.22, message=msg)

            video_path, yt_title = await asyncio.to_thread(download_youtube_video, project.source_url, project_id, dl_progress)
            title = project.title if project.title and project.title != "YouTube Video" else yt_title
            db.update_project(project_id, video_path=str(video_path), title=title)
            project = db.get_project(project_id)
            assert project is not None
        elif not project.video_path or not Path(project.video_path).is_file():
            raise RuntimeError("Uploaded video file is missing.")

        meta = await asyncio.to_thread(probe_media, Path(project.video_path))
        db.update_project(
            project_id,
            duration=meta["duration"],
            width=meta["width"],
            height=meta["height"],
            fps=meta["fps"],
        )
        project = db.get_project(project_id)
        assert project is not None
        _emit(
            job_id,
            stage="audio",
            progress=27,
            message=f"Extracting audio ({project.duration:.0f}s video)...",
        )

        # Stage 2: Extract audio & transcribe
        transcript = db.get_transcript(project_id)
        if transcript is None:
            if meta.get("has_audio", True):
                audio_path = await asyncio.to_thread(extract_audio_wav, Path(project.video_path), project_id)
                db.update_project(project_id, audio_path=str(audio_path))
                _emit(job_id, stage="transcribe", progress=32, message="Starting speech transcription (Whisper)...")

                def stt_progress(pct: float, msg: str) -> None:
                    _emit(job_id, stage="transcribe", progress=32 + pct * 0.38, message=msg)

                #transcript = await asyncio.to_thread( come back
                #    transcribe_audio,
                #    audio_path,
                #    project_id,
                #    project.duration,
                #    stt_progress,
                #)
                transcript = None
                #db.save_transcript(transcript)
            else:
                from ..models import TranscriptData

                transcript = TranscriptData(project_id=project_id, language="en", full_text="", words=[], segments=[])
                db.save_transcript(transcript)

        # Stage 3: AI highlight detection
        _emit(
            job_id,
            stage="highlights",
            progress=74,
            message=f"Analyzing transcript with {project.provider} ({project.model})...",
        )
        suggestions: list[ClipSuggestion] = []
        #if transcript.segments: come back
        #    detector = create_detector(project.provider, project.model)
        #    suggestions = await detector.analyze(
        #        transcript_segments=transcript.segments,
        #        words=transcript.words,
        #        video_duration=project.duration,
        #        user_prompt=project.prompt,
        #        mode=project.mode,
        #        min_duration=project.min_duration,
        #        max_duration=project.max_duration,
        #        max_clips=project.max_clips,
        #    )
        suggestions: list[ClipSuggestion] = []

# Skip AI highlight detection when transcription is disabled.
        if transcript and transcript.segments:
            detector = create_detector(project.provider, project.model)
            suggestions = await detector.analyze(
                transcript_segments=transcript.segments,
                words=transcript.words,
                video_duration=project.duration,
                user_prompt=project.prompt,
                mode=project.mode,
                min_duration=project.min_duration,
                max_duration=project.max_duration,
                max_clips=project.max_clips,
            )

        if not suggestions:
            suggestions = _fallback_clips(
                project.duration,
                project.mode,
                project.max_clips,
                project.max_duration,
            )

        # Stage 4: Save clip layers
        _emit(job_id, stage="saving", progress=94, message=f"Creating {len(suggestions)} editable clip layer(s)...")
        clips = _save_suggestions_as_clips(project_id, suggestions)

        db.update_project(project_id, status="ready")
        _emit(
            job_id,
            status="completed",
            stage="done",
            progress=100,
            message=f"Ready! Generated {len(clips)} clip(s).",
            result={"clip_count": len(clips)},
        )
    except Exception as exc:
        db.update_project(project_id, status="error")
        _emit(
            job_id,
            status="failed",
            stage="error",
            progress=0,
            message=str(exc),
            error=str(exc),
        )


async def run_reanalyze_pipeline(project_id: str, job_id: str) -> None:
    project = db.get_project(project_id)
    if not project:
        _emit(job_id, status="failed", stage="error", error="Project not found.", message="Project not found.")
        return

    transcript = db.get_transcript(project_id)
    if not transcript:
        await run_processing_pipeline(project_id, job_id)
        return

    try:
        db.update_project(project_id, status="processing")
        _emit(
            job_id,
            status="running",
            stage="highlights",
            progress=20,
            message=f"Re-analyzing transcript with {project.provider} ({project.model})...",
        )
        detector = create_detector(project.provider, project.model)
        suggestions = await detector.analyze(
            transcript_segments=transcript.segments,
            words=transcript.words,
            video_duration=project.duration,
            user_prompt=project.prompt,
            mode=project.mode,
            min_duration=project.min_duration,
            max_duration=project.max_duration,
            max_clips=project.max_clips,
        )
        if not suggestions:
            suggestions = _fallback_clips(
                project.duration,
                project.mode,
                project.max_clips,
                project.max_duration,
            )

        clips = _save_suggestions_as_clips(project_id, suggestions)
        db.update_project(project_id, status="ready")
        _emit(
            job_id,
            status="completed",
            stage="done",
            progress=100,
            message=f"Generated {len(clips)} fresh clip(s).",
            result={"clip_count": len(clips)},
        )
    except Exception as exc:
        db.update_project(project_id, status="ready")
        _emit(
            job_id,
            status="failed",
            stage="error",
            progress=0,
            message=str(exc),
            error=str(exc),
        )


async def run_export_pipeline(project_id: str, job_id: str, clip_ids: list[str] | None = None) -> None:
    project = db.get_project(project_id)
    if not project:
        _emit(job_id, status="failed", stage="error", error="Project not found.", message="Project not found.")
        return

    transcript = db.get_transcript(project_id)
    words = transcript.words if transcript else []
    all_clips = db.list_clips(project_id)

    if clip_ids:
        wanted = set(clip_ids)
        targets = [c for c in all_clips if c.id in wanted]
    else:
        targets = [c for c in all_clips if c.enabled]

    if not targets:
        _emit(
            job_id,
            status="failed",
            stage="error",
            error="No clips selected for export.",
            message="No clips selected for export.",
        )
        return

    try:
        exported: list[dict] = []
        total = len(targets)
        _emit(job_id, status="running", stage="export", progress=2, message=f"Exporting {total} clip(s)...")

        for idx, clip in enumerate(targets):
            base = (idx / total) * 100.0
            span = 100.0 / total

            def clip_progress(pct: float, msg: str, _idx: int = idx, _base: float = base, _span: float = span, _title: str = clip.title) -> None:
                _emit(
                    job_id,
                    stage="export",
                    progress=_base + (pct / 100.0) * _span,
                    message=f"[{_idx + 1}/{total}] {_title}: {msg}",
                )

            out_path = await asyncio.to_thread(export_clip_mp4, project, clip, words, clip_progress)
            db.update_clip(clip.id, export_path=str(out_path))
            exported.append(
                {
                    "clip_id": clip.id,
                    "title": clip.title,
                    "download_url": f"/api/clips/{clip.id}/download",
                    "path": str(out_path),
                }
            )

        _emit(
            job_id,
            status="completed",
            stage="done",
            progress=100,
            message=f"Exported {len(exported)} MP4 clip(s) to storage/exports/.",
            result={"exported": exported},
        )
    except Exception as exc:
        _emit(
            job_id,
            status="failed",
            stage="error",
            progress=0,
            message=str(exc),
            error=str(exc),
        )
