from __future__ import annotations

import asyncio
import hashlib
import uuid
from pathlib import Path

from .. import db
from ..config import settings
from ..models import ClipModel, ProjectModel, TranscriptData, WordToken
from .events import event_bus
from .highlight_detection.base import ClipSuggestion, snap_and_validate_clips
from .highlight_detection.factory import create_detector
from .ingest import download_youtube_video, probe_media
from .transcription import extract_audio_wav, transcribe_audio
from .video_export import export_clip_mp4


MAX_CANDIDATE_ATTEMPTS = 3
CONTENT_SIMILARITY_THRESHOLD = 0.8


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
                reason="Time-based fallback; transcript-based AI highlight analysis was not performed.",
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
                reason="Time-based fallback; transcript-based AI highlight analysis was not performed.",
                score=70,
            )
        )
    return clips


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _transcript_is_compatible(
    transcript: TranscriptData | None,
    source_sha256: str,
    mode: str,
    language: str | None,
) -> bool:
    if transcript is None or mode == "off":
        return False
    return (
        transcript.source_sha256 == source_sha256
        and transcript.requested_mode == mode
        and transcript.requested_language == (language if mode == "specified" else None)
    )


def _job_cancel_requested(job_id: str) -> bool:
    job = db.get_job(job_id)
    return bool(job and job.cancel_requested)


def _cancel_job(job_id: str, project_id: str, message: str) -> None:
    db.update_project(project_id, status="cancelled")
    _emit(job_id, status="cancelled", stage="cancelled", message=message)


def _suggestions_as_clips(project_id: str, suggestions: list[ClipSuggestion]) -> list[ClipModel]:
    return [
        ClipModel(
            id=uuid.uuid4().hex[:12],
            project_id=project_id,
            layer_index=index,
            title=suggestion.title,
            hook_text=suggestion.hook_text,
            reason=suggestion.reason,
            score=suggestion.score,
            start_time=suggestion.start,
            end_time=suggestion.end,
            segments=[{"start": suggestion.start, "end": suggestion.end}],
            enabled=True,
            crop_mode="crop",
            crop_x=0.0,
            caption_template_id="hormozi_pop",
            caption_overrides={},
            hook_enabled=bool(suggestion.hook_text.strip()),
            hook_duration=3.0,
        )
        for index, suggestion in enumerate(suggestions)
    ]


def _save_suggestions_as_clips(project_id: str, suggestions: list[ClipSuggestion]) -> list[ClipModel]:
    clips = _suggestions_as_clips(project_id, suggestions)
    return db.replace_project_clips(
        project_id,
        [clip.model_dump() for clip in clips],
    )


def _requested_clip_count(project: ProjectModel) -> int:
    return 1 if project.mode == "single" else project.max_clips


def _candidate_shortfall_reason(
    requested: int,
    achieved: int,
    *,
    used_fallback: bool,
) -> str | None:
    if achieved >= requested:
        return None
    if used_fallback:
        return (
            f"The deterministic fallback produced {achieved} clip(s) for this source; "
            f"{requested} were requested."
        )
    return (
        f"The AI returned {achieved} distinct valid clip(s) after "
        f"{MAX_CANDIDATE_ATTEMPTS} attempts; {requested} were requested. "
        "The source may not contain enough distinct moments that meet the selected constraints."
    )


async def _analyze_with_retries(
    project: ProjectModel,
    transcript: TranscriptData,
    job_id: str,
) -> list[ClipSuggestion]:
    target = _requested_clip_count(project)
    collected: list[ClipSuggestion] = []
    detector = create_detector(project.provider, project.model)
    assets = db.list_project_assets(project.id)
    asset_context = ""
    if assets:
        asset_context = (
            "\n\nSupplementary assets available in this project (metadata only; their pixels and "
            "audio have not been analyzed):\n"
            + "\n".join(
                f"- ID {asset.id}; type {asset.asset_type}; filename {asset.filename}; "
                f"description {asset.description or '(none)'}"
                for asset in assets
            )
            + "\nDo not claim to have seen or heard these assets. They can be placed manually "
            "by the user in the editor."
        )

    for attempt in range(MAX_CANDIDATE_ATTEMPTS):
        if _job_cancel_requested(job_id):
            break
        remaining = max(1, target - len(collected))
        prompt = project.prompt + asset_context
        if attempt:
            excluded = ", ".join(
                f"{clip.start:.1f}-{clip.end:.1f}s" for clip in collected
            ) or "none"
            prompt = (
                f"{prompt}\n\nFind {remaining} additional distinct clip(s). "
                f"Do not repeat or closely overlap these already selected ranges: {excluded}. "
                "Only return genuinely different moments."
            )
        new_candidates = await detector.analyze(
            transcript_segments=transcript.segments,
            words=transcript.words,
            video_duration=project.duration,
            user_prompt=prompt,
            mode=project.mode,
            min_duration=project.min_duration,
            max_duration=project.max_duration,
            max_clips=remaining,
            overlap_threshold=project.overlap_threshold,
        )
        collected = snap_and_validate_clips(
            suggestions=collected + new_candidates,
            segments=transcript.segments,
            words=transcript.words,
            video_duration=project.duration,
            min_duration=project.min_duration,
            max_duration=project.max_duration,
            max_clips=target,
            mode=project.mode,
            overlap_threshold=project.overlap_threshold,
            content_similarity_threshold=CONTENT_SIMILARITY_THRESHOLD,
        )
        if len(collected) >= target:
            break
    return collected


async def run_processing_pipeline(
    project_id: str, job_id: str, *, create_proposal: bool = False
) -> None:
    project = db.get_project(project_id)
    if not project:
        _emit(job_id, status="failed", stage="error", error="Project not found.", message="Project not found.")
        return

    try:
        create_proposal = create_proposal or bool(db.list_clips(project_id))
        db.update_project(project_id, status="processing", highlight_analysis_status="pending")
        _emit(job_id, status="running", stage="ingest", progress=3, message="Preparing source video...")
        if _job_cancel_requested(job_id):
            _cancel_job(job_id, project_id, "Processing cancelled before ingest.")
            return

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
        if _job_cancel_requested(job_id):
            _cancel_job(job_id, project_id, "Processing cancelled after source preparation.")
            return

        source_sha256 = await asyncio.to_thread(_sha256_file, Path(project.video_path))
        existing_transcript = db.get_transcript(project_id)
        job = db.get_job(job_id)
        force_retranscribe = bool(job and job.force_retranscribe)
        requested_mode = project.transcription_mode
        requested_language = project.transcription_language if requested_mode == "specified" else None
        compatible_transcript = _transcript_is_compatible(
            existing_transcript,
            source_sha256,
            requested_mode,
            requested_language,
        )

        _emit(
            job_id,
            stage="audio",
            progress=27,
            message=f"Extracting audio ({project.duration:.0f}s video)...",
        )

        # Stage 2: Reuse or create transcript, independently of caption rendering.
        transcript_for_captions: TranscriptData | None = None
        transcript_for_analysis: TranscriptData | None = None
        if requested_mode == "off":
            db.update_project(project_id, transcription_status="skipped")
            if existing_transcript and existing_transcript.source_sha256 == source_sha256:
                transcript_for_captions = existing_transcript
            _emit(
                job_id,
                stage="transcribe_skipped",
                progress=70,
                message="Transcription skipped. Existing transcript data is preserved.",
            )
        elif compatible_transcript and not force_retranscribe:
            transcript_for_captions = existing_transcript
            transcript_for_analysis = existing_transcript
            db.update_project(project_id, transcription_status="completed")
            _emit(job_id, stage="transcribe_reused", progress=70, message="Reusing compatible transcript.")
        elif not meta.get("has_audio", True):
            transcript_for_captions = TranscriptData(
                project_id=project_id,
                language="und",
                full_text="",
                words=[],
                segments=[],
                source_sha256=source_sha256,
                requested_mode=requested_mode,
                requested_language=requested_language,
            )
            db.save_transcript(transcript_for_captions)
            transcript_for_analysis = transcript_for_captions
            db.update_project(project_id, transcription_status="completed")
            _emit(job_id, stage="transcribe_done", progress=70, message="Source has no audio; transcript is empty.")
        else:
            if _job_cancel_requested(job_id):
                _cancel_job(job_id, project_id, "Processing cancelled before transcription started.")
                return
            db.update_project(project_id, transcription_status="running")
            audio_path = Path(project.audio_path) if project.audio_path and Path(project.audio_path).is_file() else None
            if audio_path is None:
                audio_path = await asyncio.to_thread(
                    extract_audio_wav, Path(project.video_path), project_id
                )
                db.update_project(project_id, audio_path=str(audio_path))
            _emit(job_id, stage="transcribe", progress=32, message="Starting speech transcription (Whisper)...")

            def stt_progress(pct: float, msg: str) -> None:
                _emit(job_id, stage="transcribe", progress=32 + pct * 0.38, message=msg)

            # Do not cancel this await: asyncio cannot stop the underlying Whisper thread.
            transcript_for_captions = await asyncio.to_thread(
                transcribe_audio,
                audio_path,
                project_id,
                project.duration,
                stt_progress,
                requested_language,
            )
            if _job_cancel_requested(job_id):
                _cancel_job(
                    job_id,
                    project_id,
                    "Cancellation completed after the active Whisper worker exited; its result was discarded.",
                )
                return
            transcript_for_captions.source_sha256 = source_sha256
            transcript_for_captions.requested_mode = requested_mode
            transcript_for_captions.requested_language = requested_language
            db.save_transcript(transcript_for_captions)
            transcript_for_analysis = transcript_for_captions
            db.update_project(project_id, transcription_status="completed")

        if _job_cancel_requested(job_id):
            _cancel_job(job_id, project_id, "Processing cancelled before highlight analysis.")
            return

        # Stage 3: Analyze only a transcript produced/reused for this run's settings.
        _emit(
            job_id,
            stage="highlights",
            progress=74,
            message=(
                f"Analyzing transcript with {project.provider} ({project.model})..."
                if transcript_for_analysis and transcript_for_analysis.segments
                else "Transcript context unavailable; preparing time-based fallback clips..."
            ),
        )
        suggestions: list[ClipSuggestion] = []
        if transcript_for_analysis and transcript_for_analysis.segments:
            suggestions = await _analyze_with_retries(
                project, transcript_for_analysis, job_id
            )

        if _job_cancel_requested(job_id):
            _cancel_job(job_id, project_id, "Processing cancelled after the current analysis operation completed.")
            return

        analysis_status = (
            "transcript_ai"
            if suggestions
            else "fallback_no_candidates"
            if transcript_for_analysis and transcript_for_analysis.segments
            else "fallback_no_transcript"
        )
        used_fallback = not suggestions
        if used_fallback:
            suggestions = _fallback_clips(
                project.duration,
                project.mode,
                project.max_clips,
                project.max_duration,
            )
        requested_count = _requested_clip_count(project)
        shortfall_reason = _candidate_shortfall_reason(
            requested_count,
            len(suggestions),
            used_fallback=used_fallback,
        )

        # Stage 4: Save clip layers
        _emit(job_id, stage="saving", progress=94, message=f"Creating {len(suggestions)} editable clip layer(s)...")
        proposal = None
        if create_proposal and suggestions:
            proposal = db.create_ai_proposal(
                project_id,
                job_id,
                _suggestions_as_clips(project_id, suggestions),
                requested_count,
                shortfall_reason,
            )
            clips = db.list_clips(project_id)
        elif create_proposal:
            clips = db.list_clips(project_id)
        else:
            clips = _save_suggestions_as_clips(project_id, suggestions)

        db.update_project(
            project_id,
            status="ready",
            highlight_analysis_status=analysis_status,
        )
        _emit(
            job_id,
            status="completed",
            stage="done",
            progress=100,
            message=(
                (
                    f"AI proposal ready: {len(suggestions)} clip(s) proposed; review before applying."
                    if not shortfall_reason
                    else f"AI proposal ready: {len(suggestions)} of {requested_count} requested clip(s); review before applying. {shortfall_reason}"
                )
                if proposal
                else (
                    f"Ready! Generated {len(clips)} of {requested_count} requested clip(s). {shortfall_reason}"
                    if shortfall_reason
                    else f"Ready! Generated {len(clips)} clip(s)."
                )
                if analysis_status == "transcript_ai"
                else (
                    f"Ready! Generated {len(clips)} time-based fallback clip(s); "
                    f"transcript-based AI analysis was not performed. {shortfall_reason or ''}"
                )
            ),
            result={
                "clip_count": len(suggestions) if proposal else len(clips),
                "requested_clip_count": requested_count,
                "achieved_clip_count": len(suggestions),
                "shortfall_reason": shortfall_reason,
                "proposal_id": proposal.id if proposal else None,
                "highlight_analysis_status": analysis_status,
                "requested_transcription_mode": requested_mode,
            },
        )
    except Exception as exc:
        current = db.get_project(project_id)
        fields = {"status": "error"}
        if current and current.transcription_status == "running":
            fields["transcription_status"] = "failed"
        db.update_project(project_id, **fields)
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

    if _job_cancel_requested(job_id):
        _cancel_job(job_id, project_id, "Re-analysis cancelled before it started.")
        return

    transcript = db.get_transcript(project_id) if project.transcription_mode != "off" else None
    if not transcript and project.transcription_mode != "off":
        await run_processing_pipeline(project_id, job_id, create_proposal=True)
        return

    try:
        db.update_project(project_id, status="processing")
        if transcript:
            _emit(
                job_id,
                status="running",
                stage="highlights",
                progress=20,
                message=f"Re-analyzing transcript with {project.provider} ({project.model})...",
            )
            suggestions = await _analyze_with_retries(project, transcript, job_id)
        else:
            _emit(
                job_id,
                status="running",
                stage="highlights",
                progress=20,
                message="Transcription is disabled; preparing deterministic time-based proposal...",
            )
            suggestions = []
        if _job_cancel_requested(job_id):
            _cancel_job(job_id, project_id, "Re-analysis cancelled after the current analysis operation completed.")
            return

        used_fallback = not suggestions
        analysis_status = (
            "fallback_no_transcript"
            if not transcript
            else "transcript_ai"
            if suggestions
            else "fallback_no_candidates"
        )
        if not suggestions:
            suggestions = _fallback_clips(
                project.duration,
                project.mode,
                project.max_clips,
                project.max_duration,
            )

        requested_count = _requested_clip_count(project)
        shortfall_reason = _candidate_shortfall_reason(
            requested_count,
            len(suggestions),
            used_fallback=used_fallback,
        )
        proposal = None
        if suggestions:
            proposal = db.create_ai_proposal(
                project_id,
                job_id,
                _suggestions_as_clips(project_id, suggestions),
                requested_count,
                shortfall_reason,
            )
        db.update_project(
            project_id,
            status="ready",
            highlight_analysis_status=analysis_status,
        )
        _emit(
            job_id,
            status="completed",
            stage="done",
            progress=100,
            message=(
                f"AI proposal ready: {len(suggestions)} clip(s) proposed; review before applying."
                if proposal and not shortfall_reason
                else f"AI proposal ready: {len(suggestions)} of {requested_count} requested clip(s); review before applying. {shortfall_reason}"
                if proposal
                else "No valid clips could be proposed for the current source and constraints."
            ),
            result={
                "clip_count": len(suggestions),
                "requested_clip_count": requested_count,
                "achieved_clip_count": len(suggestions),
                "shortfall_reason": shortfall_reason,
                "proposal_id": proposal.id if proposal else None,
                "highlight_analysis_status": analysis_status,
            },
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
    cues = db.ensure_caption_cues_from_transcript(project_id, transcript)
    words = [
        WordToken(id=cue.id, start=cue.start, end=cue.end, text=cue.text)
        for cue in cues
        if cue.id is not None
    ]
    all_clips = db.list_clips(project_id)
    asset_placements = []
    for placement in db.list_asset_placements(project_id):
        if not placement.enabled:
            continue
        asset = db.get_project_asset(placement.asset_id)
        if asset:
            asset_placements.append((placement, asset))

    if clip_ids:
        wanted = set(clip_ids)
        targets = [c for c in all_clips if c.id in wanted and c.enabled]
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

            out_path = await asyncio.to_thread(
                export_clip_mp4,
                project,
                clip,
                words,
                clip_progress,
                project.captions_enabled,
                asset_placements,
            )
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
