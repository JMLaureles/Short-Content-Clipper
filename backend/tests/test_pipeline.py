from __future__ import annotations

import asyncio
import threading

from app import db
from app.models import CaptionCue, ClipModel, TranscriptData, TranscriptSegment, WordToken
from app.services import pipeline
from app.services.highlight_detection.base import ClipSuggestion


class DetectorStub:
    async def analyze(self, **_kwargs):
        return [
            ClipSuggestion(
                start=1,
                end=29,
                title="Transcript highlight",
                reason="Test candidate",
                score=90,
            )
        ]


def _project(tmp_path, project_id, mode="auto", language=None):
    source = tmp_path / f"{project_id}.mp4"
    source.write_bytes(b"fixture video bytes")
    db.create_project(
        {
            "id": project_id,
            "title": project_id,
            "source_type": "upload",
            "video_path": str(source),
            "duration": 30,
            "prompt": "Test",
            "max_clips": 2,
            "max_duration": 30,
            "transcription_mode": mode,
            "transcription_language": language,
        }
    )
    return source


def _setup_pipeline(monkeypatch, has_audio=True):
    monkeypatch.setattr(
        pipeline,
        "probe_media",
        lambda _path: {
            "duration": 30.0,
            "width": 1920,
            "height": 1080,
            "fps": 30.0,
            "has_audio": has_audio,
        },
    )
    monkeypatch.setattr(pipeline, "create_detector", lambda *_args: DetectorStub())


def test_off_preserves_transcript_but_uses_labeled_fallback(tmp_path, monkeypatch):
    db.init_db()
    _setup_pipeline(monkeypatch)
    source = _project(tmp_path, "skip_transcription", mode="off")
    digest = pipeline._sha256_file(source)
    saved = TranscriptData(
        project_id="skip_transcription",
        language="en",
        full_text="Keep this transcript",
        source_sha256=digest,
        requested_mode="auto",
    )
    db.save_transcript(saved)
    monkeypatch.setattr(
        pipeline,
        "transcribe_audio",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(AssertionError("Whisper must not run")),
    )
    monkeypatch.setattr(
        pipeline,
        "create_detector",
        lambda *_args: (_ for _ in ()).throw(AssertionError("Existing transcript must not reach AI")),
    )
    db.create_processing_job("skip_job", "skip_transcription", "process")

    asyncio.run(pipeline.run_processing_pipeline("skip_transcription", "skip_job"))

    project = db.get_project("skip_transcription")
    transcript = db.get_transcript("skip_transcription")
    job = db.get_job("skip_job")
    clips = db.list_clips("skip_transcription")
    assert job is not None and job.status == "completed", job.error if job else None
    assert project is not None
    assert project.transcription_status == "skipped"
    assert project.highlight_analysis_status == "fallback_no_transcript"
    assert transcript is not None and transcript.full_text == "Keep this transcript"
    assert job is not None and job.status == "completed"
    assert job.result["highlight_analysis_status"] == "fallback_no_transcript"
    assert clips and "Time-based fallback" in clips[0].reason


def test_specified_language_reaches_pipeline_transcriber(tmp_path, monkeypatch):
    db.init_db()
    _setup_pipeline(monkeypatch)
    _project(tmp_path, "japanese_transcription", mode="specified", language="ja")
    monkeypatch.setattr(pipeline, "extract_audio_wav", lambda *_args: tmp_path / "audio.wav")
    seen = {}

    def transcribe(_path, project_id, _duration, _progress, language):
        seen["language"] = language
        return TranscriptData(
            project_id=project_id,
            language="ja",
            full_text="こんにちは",
            segments=[TranscriptSegment(id=0, start=1, end=3, text="こんにちは")],
            words=[WordToken(id=0, start=1, end=3, text="こんにちは")],
        )

    monkeypatch.setattr(pipeline, "transcribe_audio", transcribe)
    db.create_processing_job("japanese_job", "japanese_transcription", "process")

    asyncio.run(pipeline.run_processing_pipeline("japanese_transcription", "japanese_job"))

    job = db.get_job("japanese_job")
    assert job is not None and job.status == "completed", job.error if job else None
    assert seen["language"] == "ja"
    stored = db.get_transcript("japanese_transcription")
    assert stored is not None
    assert stored.requested_mode == "specified"
    assert stored.requested_language == "ja"
    assert stored.source_sha256 == pipeline._sha256_file(
        tmp_path / "japanese_transcription.mp4"
    )
    assert db.get_project("japanese_transcription").highlight_analysis_status == "transcript_ai"


def test_compatible_transcript_is_reused(tmp_path, monkeypatch):
    db.init_db()
    _setup_pipeline(monkeypatch)
    source = _project(tmp_path, "reuse_transcript", mode="specified", language="ja")
    digest = pipeline._sha256_file(source)
    saved = TranscriptData(
        project_id="reuse_transcript",
        language="ja",
        full_text="再利用",
        segments=[TranscriptSegment(id=0, start=1, end=3, text="再利用")],
        source_sha256=digest,
        requested_mode="specified",
        requested_language="ja",
    )
    db.save_transcript(saved)
    monkeypatch.setattr(
        pipeline,
        "transcribe_audio",
        lambda *_args, **_kwargs: (_ for _ in ()).throw(AssertionError("Transcript should be reused")),
    )
    db.create_processing_job("reuse_job", "reuse_transcript", "process")

    asyncio.run(pipeline.run_processing_pipeline("reuse_transcript", "reuse_job"))

    assert db.get_job("reuse_job").status == "completed"
    assert db.get_transcript("reuse_transcript").full_text == "再利用"


def test_empty_transcript_analysis_labels_fallback_without_claiming_skipped_ai(
    tmp_path, monkeypatch
):
    db.init_db()
    _setup_pipeline(monkeypatch)
    source = _project(tmp_path, "empty_analysis", mode="specified", language="en")
    db.save_transcript(
        TranscriptData(
            project_id="empty_analysis",
            language="en",
            full_text="No suitable moments",
            segments=[TranscriptSegment(id=0, start=1, end=3, text="No suitable moments")],
            source_sha256=pipeline._sha256_file(source),
            requested_mode="specified",
            requested_language="en",
        )
    )

    class EmptyDetector:
        async def analyze(self, **_kwargs):
            return []

    monkeypatch.setattr(pipeline, "create_detector", lambda *_args: EmptyDetector())
    db.create_processing_job("empty_analysis_job", "empty_analysis", "process")

    asyncio.run(pipeline.run_processing_pipeline("empty_analysis", "empty_analysis_job"))

    project = db.get_project("empty_analysis")
    assert project.highlight_analysis_status == "fallback_no_candidates"
    assert "Time-based fallback" in db.list_clips("empty_analysis")[0].reason


def test_export_pipeline_reads_edited_caption_cues_not_original_transcript(tmp_path, monkeypatch):
    db.init_db()
    project_id = "export_edited_cues"
    db.create_project(
        {
            "id": project_id,
            "title": project_id,
            "source_type": "upload",
            "video_path": str(tmp_path / "source.mp4"),
            "duration": 30,
            "prompt": "Test",
        }
    )
    db.save_transcript(
        TranscriptData(
            project_id=project_id,
            full_text="Original word",
            words=[WordToken(id=0, start=1, end=2, text="Original")],
        )
    )
    db.replace_caption_cues(
        project_id,
        [CaptionCue(id=0, start=1.25, end=2.25, text="Edited phrase")],
    )
    db.create_clip(
        project_id,
        {
            "id": "export_edited_clip",
            "title": "Export",
            "start_time": 0,
            "end_time": 10,
        },
    )
    captured = {}
    output = tmp_path / "export.mp4"
    monkeypatch.setattr(
        pipeline,
        "export_clip_mp4",
        lambda _project, _clip, words, *_args: captured.update(words=words) or output,
    )
    db.create_job("export_edited_job", project_id, "export")

    asyncio.run(pipeline.run_export_pipeline(project_id, "export_edited_job"))

    assert captured["words"][0].text == "Edited phrase"
    assert (captured["words"][0].start, captured["words"][0].end) == (1.25, 2.25)
    assert db.get_job("export_edited_job").status == "completed"


def test_changed_language_and_force_option_retranscribe(tmp_path, monkeypatch):
    for suffix, requested_language, force_retranscribe in (
        ("changed_language", "ko", False),
        ("forced", "ja", True),
    ):
        db.init_db()
        _setup_pipeline(monkeypatch)
        project_id = f"retranscribe_{suffix}"
        source = _project(tmp_path, project_id, mode="specified", language=requested_language)
        db.save_transcript(
            TranscriptData(
                project_id=project_id,
                language="ja",
                full_text="Old transcript",
                source_sha256=pipeline._sha256_file(source),
                requested_mode="specified",
                requested_language="ja",
            )
        )
        monkeypatch.setattr(pipeline, "extract_audio_wav", lambda *_args: tmp_path / "audio.wav")
        observed = []

        def transcribe(_path, transcript_project_id, _duration, _progress, language):
            observed.append(language)
            return TranscriptData(
                project_id=transcript_project_id,
                language=language or "en",
                full_text="New transcript",
                segments=[TranscriptSegment(id=0, start=1, end=3, text="New transcript")],
            )

        monkeypatch.setattr(pipeline, "transcribe_audio", transcribe)
        db.create_processing_job(
            f"job_{suffix}",
            project_id,
            "process",
            force_retranscribe=force_retranscribe,
        )

        asyncio.run(pipeline.run_processing_pipeline(project_id, f"job_{suffix}"))

        assert observed == [requested_language]
        assert db.get_transcript(project_id).full_text == "New transcript"


def test_cancellation_waits_for_whisper_worker_and_prevents_restart(tmp_path, monkeypatch):
    db.init_db()
    _setup_pipeline(monkeypatch)
    _project(tmp_path, "cancel_during_whisper")
    monkeypatch.setattr(pipeline, "extract_audio_wav", lambda *_args: tmp_path / "audio.wav")
    entered = threading.Event()
    release = threading.Event()

    def slow_transcribe(_path, project_id, _duration, _progress, _language):
        entered.set()
        release.wait(timeout=10)
        return TranscriptData(project_id=project_id, language="en")

    monkeypatch.setattr(pipeline, "transcribe_audio", slow_transcribe)
    db.create_processing_job("cancel_job", "cancel_during_whisper", "process")

    async def run_and_cancel():
        task = asyncio.create_task(
            pipeline.run_processing_pipeline("cancel_during_whisper", "cancel_job")
        )
        assert await asyncio.to_thread(entered.wait, 5)
        db.request_job_cancellation("cancel_job")
        assert db.get_job("cancel_job").status == "running"
        try:
            db.create_processing_job("too_soon", "cancel_during_whisper", "process")
            assert False, "Restart must wait for the active worker."
        except ValueError:
            pass
        release.set()
        await task

    asyncio.run(run_and_cancel())

    job = db.get_job("cancel_job")
    assert job is not None and job.status == "cancelled"
    assert db.get_transcript("cancel_during_whisper") is None
    next_job = db.create_processing_job("after_cancel", "cancel_during_whisper", "process")
    assert next_job.status == "queued"


def test_candidate_retries_report_shortfall_without_fabricating_clips(tmp_path, monkeypatch):
    db.init_db()
    _setup_pipeline(monkeypatch)
    source = _project(tmp_path, "candidate_shortfall")
    db.save_transcript(
        TranscriptData(
            project_id="candidate_shortfall",
            full_text="One distinct moment",
            segments=[TranscriptSegment(id=0, start=1, end=29, text="One distinct moment")],
            source_sha256=pipeline._sha256_file(source),
            requested_mode="auto",
        )
    )
    calls = []

    class OneCandidateDetector:
        async def analyze(self, **kwargs):
            calls.append(kwargs["max_clips"])
            return [
                ClipSuggestion(
                    start=1,
                    end=29,
                    title="Only candidate",
                    reason="One distinct moment",
                    score=90,
                )
            ]

    monkeypatch.setattr(pipeline, "create_detector", lambda *_args: OneCandidateDetector())
    db.create_processing_job("candidate_shortfall_job", "candidate_shortfall", "process")

    asyncio.run(pipeline.run_processing_pipeline("candidate_shortfall", "candidate_shortfall_job"))

    job = db.get_job("candidate_shortfall_job")
    assert job is not None and job.status == "completed"
    assert calls == [2, 1, 1]
    assert job.result["requested_clip_count"] == 2
    assert job.result["achieved_clip_count"] == 1
    assert "after 3 attempts" in job.result["shortfall_reason"]
    assert len(db.list_clips("candidate_shortfall")) == 1


def test_highlight_prompt_receives_only_asset_metadata(tmp_path, monkeypatch):
    db.init_db()
    project_id = "asset_prompt_context"
    db.create_project(
        {
            "id": project_id,
            "title": project_id,
            "source_type": "upload",
            "video_path": str(tmp_path / "source.mp4"),
            "duration": 30,
            "prompt": "Find a concise highlight",
            "max_clips": 1,
        }
    )
    db.create_project_asset(
        {
            "id": "asset_prompt_broll",
            "project_id": project_id,
            "asset_type": "footage",
            "filename": "b-roll.mp4",
            "description": "A city street at night",
            "mime_type": "video/mp4",
            "size_bytes": 100,
            "duration": 10,
            "width": 640,
            "height": 360,
            "path": str(tmp_path / "b-roll.mp4"),
        }
    )
    observed_prompts = []

    class MetadataDetector:
        async def analyze(self, **kwargs):
            observed_prompts.append(kwargs["user_prompt"])
            return []

    monkeypatch.setattr(pipeline, "create_detector", lambda *_args: MetadataDetector())
    project = db.get_project(project_id)
    transcript = TranscriptData(
        project_id=project_id,
        segments=[TranscriptSegment(id=0, start=0, end=30, text="A complete transcript.")],
    )
    asyncio.run(pipeline._analyze_with_retries(project, transcript, "no-job"))

    assert len(observed_prompts) == pipeline.MAX_CANDIDATE_ATTEMPTS
    assert "asset_prompt_broll" in observed_prompts[0]
    assert "A city street at night" in observed_prompts[0]
    assert "metadata only" in observed_prompts[0]
    assert "pixels and audio have not been analyzed" in observed_prompts[0]


def test_reanalysis_proposal_is_reviewable_and_undo_restores_existing_clips(tmp_path):
    db.init_db()
    _project(tmp_path, "proposal_undo", mode="off")
    original = db.create_clip(
        "proposal_undo",
        {"id": "proposal_original", "title": "Keep this edit", "start_time": 5, "end_time": 15},
    )
    db.create_processing_job("proposal_undo_job", "proposal_undo", "reanalyze")

    asyncio.run(pipeline.run_reanalyze_pipeline("proposal_undo", "proposal_undo_job"))

    job = db.get_job("proposal_undo_job")
    assert job is not None and job.status == "completed"
    proposal_id = job.result["proposal_id"]
    assert proposal_id
    proposal = db.get_ai_proposal(proposal_id)
    assert proposal is not None and proposal.status == "pending"
    assert [clip.id for clip in proposal.before_clips] == [original.id]
    assert proposal.after_clips
    assert [clip.id for clip in db.list_clips("proposal_undo")] == [original.id]

    applied, applied_clips = db.apply_ai_proposal("proposal_undo", proposal_id)
    assert applied.status == "applied"
    assert applied_clips[0].reason.startswith("Time-based fallback")

    undone, restored = db.undo_ai_proposal("proposal_undo", proposal_id)
    assert undone.status == "undone"
    assert len(restored) == 1
    assert restored[0].id == original.id
    assert restored[0].title == "Keep this edit"


def test_proposal_apply_rejects_clip_changes_made_after_proposal(tmp_path):
    db.init_db()
    _project(tmp_path, "proposal_stale", mode="off")
    original = db.create_clip(
        "proposal_stale",
        {"id": "proposal_stale_original", "title": "Before", "start_time": 5, "end_time": 15},
    )
    db.create_processing_job("proposal_stale_job", "proposal_stale", "reanalyze")
    after = ClipModel(
        id="proposal_stale_after",
        project_id="proposal_stale",
        layer_index=0,
        title="Proposed",
        start_time=0,
        end_time=20,
    )
    proposal = db.create_ai_proposal("proposal_stale", "proposal_stale_job", [after], 2, None)
    db.update_clip(original.id, title="Newer user edit")

    try:
        db.apply_ai_proposal("proposal_stale", proposal.id)
        assert False, "Applying a stale proposal must not overwrite newer edits."
    except ValueError as exc:
        assert "changed after this proposal" in str(exc)
    assert db.get_clip(original.id).title == "Newer user edit"


def test_proposal_undo_rejects_edits_made_after_apply(tmp_path):
    db.init_db()
    _project(tmp_path, "proposal_undo_stale", mode="off")
    db.create_clip(
        "proposal_undo_stale",
        {"id": "proposal_undo_stale_before", "title": "Original", "start_time": 2, "end_time": 12},
    )
    job = db.create_processing_job("proposal_undo_stale_job", "proposal_undo_stale", "reanalyze")
    after = ClipModel(
        id="proposal_undo_stale_after",
        project_id="proposal_undo_stale",
        layer_index=0,
        title="Proposed",
        start_time=0,
        end_time=20,
        segments=[{"start": 0, "end": 20}],
    )
    proposal = db.create_ai_proposal("proposal_undo_stale", job.id, [after], 2, None)
    _, applied = db.apply_ai_proposal("proposal_undo_stale", proposal.id)
    db.update_clip(applied[0].id, title="User changed this after applying")

    try:
        db.undo_ai_proposal("proposal_undo_stale", proposal.id)
        assert False, "Undo must not overwrite edits made after applying the proposal."
    except ValueError as exc:
        assert "undo would overwrite newer edits" in str(exc)
    assert db.get_clip(applied[0].id).title == "User changed this after applying"
