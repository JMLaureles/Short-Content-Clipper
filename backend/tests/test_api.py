from fastapi.testclient import TestClient

from app import db
from app import config
from app.api import projects as projects_api
from app.services import assets as assets_service
from app.main import app
from app.models import ClipModel, TranscriptData, WordToken


def test_timeline_restore_endpoint_is_atomic_and_preserves_tracks_and_ids():
    db.init_db()
    pid = "timeline_restore_atomic"
    db.create_project(
        {
            "id": pid,
            "title": "Restore Test",
            "source_type": "upload",
            "video_path": None,
            "duration": 30.0,
            "prompt": "Test",
        }
    )
    db.create_clip(
        pid,
        {
            "id": "restore_clip_keep",
            "title": "Original",
            "start_time": 0.0,
            "end_time": 10.0,
        },
    )
    asset = db.create_project_asset(
        {
            "id": "restore_asset_keep",
            "project_id": pid,
            "asset_type": "image",
            "filename": "keep.png",
            "mime_type": "image/png",
            "size_bytes": 10,
            "duration": 0,
            "width": 100,
            "height": 100,
            "path": "storage/assets/keep.png",
        }
    )
    placement = db.create_asset_placement(
        pid,
        asset.id,
        {
            "start_time": 1.0,
            "end_time": 4.0,
            "track_id": 3,
            "canvas_x": 0.1,
            "canvas_y": 0.2,
            "canvas_width": 0.3,
            "canvas_height": 0.4,
            "enabled": True,
        },
    )
    try:
        payload = {
            "clips": [
                {
                    "id": "restore_clip_keep",
                    "project_id": pid,
                    "layer_index": 0,
                    "title": "Changed",
                    "start_time": 2.0,
                    "end_time": 12.0,
                    "segments": [{"start": 2.0, "end": 12.0}],
                    "enabled": True,
                    "muted": True,
                    "caption_template_id": "hormozi_pop",
                    "caption_overrides": {"word_texts": {}, "hidden_word_ids": []},
                    "hook_enabled": True,
                    "hook_duration": 3.0,
                    "hook_track_id": 2,
                    "hook_visible": False,
                    "hook_start_time": 2.0,
                    "hook_end_time": 5.0,
                    "hook_canvas_x": 0.2,
                    "hook_canvas_y": 0.3,
                    "hook_canvas_width": 0.5,
                    "hook_canvas_height": 0.2,
                    "hook_rotation": 7.0,
                }
            ],
            "caption_cues": [
                {"id": 4, "start": 2.0, "end": 4.0, "text": "Restore me"},
                {"id": 4, "start": 5.0, "end": 6.0, "text": "Duplicate"},
            ],
            "placements": [
                {
                    "id": placement.id,
                    "project_id": pid,
                    "asset_id": asset.id,
                    "asset_type": "image",
                    "filename": asset.filename,
                    "asset_url": asset.asset_url,
                    "start_time": 10.0,
                    "end_time": 12.0,
                    "asset_start_time": 2.0,
                    "volume": 1.0,
                    "canvas_x": 0.1,
                    "canvas_y": 0.2,
                    "canvas_width": 0.3,
                    "canvas_height": 0.4,
                    "opacity": 1.0,
                    "enabled": False,
                    "track_id": 7,
                }
            ],
        }
        rejected = client.post(f"/api/projects/{pid}/timeline/restore", json=payload)
        assert rejected.status_code == 422
        assert db.list_clips(pid)[0].title == "Original"
        assert db.list_asset_placements(pid)[0].track_id == 3

        payload["caption_cues"] = [
            {"id": 4, "start": 2.0, "end": 4.0, "text": "Restore me"}
        ]
        restored = client.post(f"/api/projects/{pid}/timeline/restore", json=payload)
        assert restored.status_code == 200
        restored_clip = db.list_clips(pid)[0]
        assert restored_clip.id == "restore_clip_keep"
        assert restored_clip.title == "Changed"
        assert restored_clip.muted is True
        assert restored_clip.hook_track_id == 2
        assert restored_clip.hook_visible is False
        restored_placement = db.list_asset_placements(pid)[0]
        assert restored_placement.id == placement.id
        assert restored_placement.track_id == 7
        assert restored_placement.enabled is False
        assert restored_placement.asset_start_time == 2.0
    finally:
        db.delete_project(pid)


def test_analysis_settings_persist_and_validate():
    db.init_db()
    pid = "analysis_settings"
    db.create_project(
        {
            "id": pid,
            "title": "Analysis Settings",
            "source_type": "upload",
            "video_path": None,
            "duration": 20.0,
            "prompt": "Test",
        }
    )
    try:
        response = client.patch(
            f"/api/projects/{pid}/analysis-settings",
            json={
                "analysis_mode": "combined",
                "frame_interval_seconds": 1.5,
                "frame_max_count": 30,
            },
        )
        assert response.status_code == 200
        assert response.json()["analysis_mode"] == "combined"
        assert response.json()["frame_interval_seconds"] == 1.5
        assert response.json()["frame_max_count"] == 30
        detail = client.get(f"/api/projects/{pid}")
        assert detail.status_code == 200
        assert detail.json()["project"]["analysis_mode"] == "combined"
    finally:
        db.delete_project(pid)


def test_asset_placement_z_index_persists_after_reload():
    db.init_db()
    pid = "placement_z_index"
    db.create_project(
        {
            "id": pid,
            "title": "Z index",
            "source_type": "upload",
            "video_path": None,
            "duration": 20.0,
            "prompt": "Test",
        }
    )
    asset = db.create_project_asset(
        {
            "id": "z_asset",
            "project_id": pid,
            "asset_type": "image",
            "filename": "z.png",
            "mime_type": "image/png",
            "size_bytes": 10,
            "path": "storage/assets/z.png",
        }
    )
    placement = db.create_asset_placement(
        pid,
        asset.id,
        {"start_time": 1.0, "end_time": 4.0, "track_id": 0, "z_index": 2},
    )
    try:
        updated = client.patch(
            f"/api/projects/{pid}/asset-placements/{placement.id}",
            json={"z_index": 5},
        )
        assert updated.status_code == 200
        assert updated.json()["z_index"] == 5
        detail = client.get(f"/api/projects/{pid}")
        assert detail.status_code == 200
        assert detail.json()["asset_placements"][0]["z_index"] == 5
    finally:
        db.delete_project(pid)


def test_timeline_restore_accepts_swapped_overlay_times():
    db.init_db()
    pid = "timeline_restore_swapped_overlay"
    db.create_project(
        {
            "id": pid,
            "title": "Swapped Overlay Test",
            "source_type": "upload",
            "video_path": None,
            "duration": 30.0,
            "prompt": "Test",
        }
    )
    asset_a = db.create_project_asset(
        {
            "id": "swapped_asset_a",
            "project_id": pid,
            "asset_type": "image",
            "filename": "a.png",
            "mime_type": "image/png",
            "size_bytes": 10,
            "path": "storage/assets/a.png",
        }
    )
    asset_b = db.create_project_asset(
        {
            "id": "swapped_asset_b",
            "project_id": pid,
            "asset_type": "image",
            "filename": "b.png",
            "mime_type": "image/png",
            "size_bytes": 10,
            "path": "storage/assets/b.png",
        }
    )
    placement_a = db.create_asset_placement(
        pid,
        asset_a.id,
        {"start_time": 1.0, "end_time": 5.0, "track_id": 2},
    )
    placement_b = db.create_asset_placement(
        pid,
        asset_b.id,
        {"start_time": 8.0, "end_time": 12.0, "track_id": 3},
    )
    try:
        payload = {
            "clips": [],
            "caption_cues": [],
            "placements": [
                {
                    **placement_a.model_dump(),
                    "asset_type": "image",
                    "filename": "a.png",
                    "asset_url": placement_a.asset_url,
                    "start_time": 8.0,
                    "end_time": 12.0,
                    "track_id": 3,
                },
                {
                    **placement_b.model_dump(),
                    "asset_type": "image",
                    "filename": "b.png",
                    "asset_url": placement_b.asset_url,
                    "start_time": 1.0,
                    "end_time": 5.0,
                    "track_id": 2,
                },
            ],
        }
        result = client.post(f"/api/projects/{pid}/timeline/restore", json=payload)
        assert result.status_code == 200
        placements = {
            placement.id: placement
            for placement in db.list_asset_placements(pid)
        }
        assert placements[placement_a.id].start_time == 8.0
        assert placements[placement_a.id].track_id == 3
        assert placements[placement_b.id].start_time == 1.0
        assert placements[placement_b.id].track_id == 2
    finally:
        db.delete_project(pid)


def test_timeline_restore_skips_missing_asset_and_reports_it():
    db.init_db()
    pid = "timeline_restore_missing_asset"
    db.create_project(
        {
            "id": pid,
            "title": "Missing Asset Restore",
            "source_type": "upload",
            "video_path": None,
            "duration": 20.0,
            "prompt": "Test",
        }
    )
    try:
        payload = {
            "clips": [],
            "caption_cues": [],
            "placements": [
                {
                    "id": "missing-placement",
                    "project_id": pid,
                    "asset_id": "missing-asset",
                    "asset_type": "image",
                    "filename": "gone.png",
                    "asset_url": "/api/projects/x/assets/missing-asset/file",
                    "start_time": 1.0,
                    "end_time": 3.0,
                    "asset_start_time": 0.0,
                    "volume": 1.0,
                    "canvas_x": 0.1,
                    "canvas_y": 0.1,
                    "canvas_width": 0.3,
                    "canvas_height": 0.3,
                    "opacity": 1.0,
                    "enabled": True,
                    "track_id": 5,
                }
            ],
        }
        result = client.post(f"/api/projects/{pid}/timeline/restore", json=payload)
        assert result.status_code == 200
        assert result.json()["skipped_asset_placements"] == [
            {"id": "missing-placement", "asset_id": "missing-asset", "filename": "gone.png"}
        ]
        assert db.list_asset_placements(pid) == []
    finally:
        db.delete_project(pid)


client = TestClient(app)


def test_health_and_templates():
    db.init_db()
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}

    tpl = client.get("/api/templates")
    assert tpl.status_code == 200
    assert len(tpl.json()) == 6


def test_clip_mute_persists_and_defaults_false():
    db.init_db()
    pid = "clip_mute_test"
    db.create_project(
        {
            "id": pid,
            "title": "Mute Test",
            "source_type": "upload",
            "video_path": None,
            "duration": 30.0,
            "prompt": "Test",
        }
    )
    clip = db.create_clip(
        pid,
        {"id": "mute_clip", "title": "Muted", "start_time": 2.0, "end_time": 12.0},
    )
    try:
        assert clip.muted is False
        response = client.patch(f"/api/clips/{clip.id}", json={"muted": True})
        assert response.status_code == 200
        assert response.json()["muted"] is True
        reloaded = client.get(f"/api/projects/{pid}")
        assert reloaded.status_code == 200
        assert reloaded.json()["clips"][0]["muted"] is True
    finally:
        db.delete_project(pid)


def test_clip_crud_flow():
    db.init_db()
    pid = "test_proj_crud"
    db.create_project(
        {
            "id": pid,
            "title": "CRUD Test Project",
            "source_type": "upload",
            "video_path": None,
            "duration": 90.0,
            "prompt": "Test prompt",
        }
    )
    try:
        add = client.post(
            f"/api/projects/{pid}/clips",
            json={"title": "Layer A", "start_time": 5.0, "end_time": 35.0},
        )
        assert add.status_code == 200
        clip_id = add.json()["id"]

        patch = client.patch(
            f"/api/clips/{clip_id}",
            json={
                "start_time": 8.0,
                "end_time": 38.0,
                "caption_template_id": "neon_punch",
                "caption_overrides": {"word_texts": {"0": "Yo"}, "hidden_word_ids": []},
                "hook_visible": True,
                "hook_start_time": 9.0,
                "hook_end_time": 12.0,
                "hook_canvas_x": 0.2,
                "hook_canvas_y": 0.15,
                "hook_canvas_width": 0.6,
                "hook_canvas_height": 0.15,
                "hook_rotation": 5.0,
            },
        )
        assert patch.status_code == 200
        body = patch.json()
        assert body["start_time"] == 8.0
        assert body["caption_template_id"] == "neon_punch"
        assert body["caption_overrides"]["word_texts"]["0"] == "Yo"
        assert body["hook_visible"] is True
        assert body["hook_start_time"] == 9.0
        assert body["hook_end_time"] == 12.0
        assert body["hook_rotation"] == 5.0

        detail = client.get(f"/api/projects/{pid}")
        assert detail.status_code == 200
        assert len(detail.json()["clips"]) == 1

        rm = client.delete(f"/api/clips/{clip_id}")
        assert rm.status_code == 200
    finally:
        db.delete_project(pid)


def test_clip_split_api_preserves_edit_settings_and_rejects_unsupported_segments():
    db.init_db()
    pid = "test_clip_split"
    db.create_project(
        {
            "id": pid,
            "title": "Split clip",
            "source_type": "upload",
            "video_path": None,
            "duration": 30,
            "prompt": "Test",
        }
    )
    original = db.create_clip(
        pid,
        {
            "id": "split_original",
            "title": "Original",
            "start_time": 2,
            "end_time": 20,
            "hook_text": "Opening hook",
            "caption_template_id": "neon_punch",
            "crop_mode": "blur",
            "crop_x": 0.4,
            "muted": True,
        },
    )
    try:
        split = client.post(f"/api/clips/{original.id}/split", json={"split_time": 9})
        assert split.status_code == 200
        left, right = split.json()["left"], split.json()["right"]
        assert (left["start_time"], left["end_time"]) == (2, 9)
        assert (right["start_time"], right["end_time"]) == (9, 20)
        assert left["crop_mode"] == right["crop_mode"] == "blur"
        assert left["caption_template_id"] == right["caption_template_id"] == "neon_punch"
        assert left["hook_enabled"] is True
        assert right["hook_enabled"] is False
        assert left["muted"] is True
        assert right["muted"] is True
        assert right["hook_text"] == ""

        invalid = client.post(f"/api/clips/{original.id}/split", json={"split_time": 2.1})
        assert invalid.status_code == 422
        assert len(db.list_clips(pid)) == 2

        unsupported = db.create_clip(
            pid,
            {
                "id": "split_multisegment",
                "title": "Multi segment",
                "start_time": 0,
                "end_time": 10,
                "segments": [{"start": 0, "end": 4}, {"start": 6, "end": 10}],
            },
        )
        refused = client.post(
            f"/api/clips/{unsupported.id}/split", json={"split_time": 5}
        )
        assert refused.status_code == 422
        assert db.get_clip(unsupported.id).segments == unsupported.segments
    finally:
        db.delete_project(pid)


def test_transcription_options_are_validated_and_persisted():
    db.init_db()
    invalid = client.post(
        "/api/projects/youtube",
        json={"url": "https://youtu.be/example", "transcription_mode": "specified"},
    )
    assert invalid.status_code == 422

    project = db.create_project(
        {
            "id": "test_transcription_options",
            "title": "Options",
            "source_type": "upload",
            "video_path": None,
            "prompt": "Test",
            "transcription_mode": "specified",
            "transcription_language": "ja",
            "captions_enabled": False,
        }
    )
    try:
        detail = client.get(f"/api/projects/{project.id}")
        assert detail.status_code == 200
        assert detail.json()["project"]["transcription_mode"] == "specified"
        assert detail.json()["project"]["transcription_language"] == "ja"
        assert detail.json()["project"]["captions_enabled"] is False
    finally:
        db.delete_project(project.id)


def test_processing_jobs_are_locked_until_terminal_and_cancellable():
    db.init_db()
    pid = "test_processing_lock"
    db.create_project(
        {
            "id": pid,
            "title": "Processing lock",
            "source_type": "upload",
            "video_path": None,
            "prompt": "Test",
        }
    )
    first = db.create_processing_job("test_job_first", pid, "process")
    try:
        try:
            db.create_processing_job("test_job_overlap", pid, "reanalyze")
            assert False, "An active processing job must block another."
        except ValueError:
            pass

        cancelled = client.post(f"/api/jobs/{first.id}/cancel")
        assert cancelled.status_code == 200
        assert cancelled.json()["cancel_requested"] is True
        assert cancelled.json()["status"] == "queued"

        db.update_job(first.id, status="cancelled")
        second = db.create_processing_job("test_job_after_cancel", pid, "process")
        assert second.status == "queued"
    finally:
        db.delete_project(pid)


def test_output_dimensions_are_validated_and_persisted():
    db.init_db()
    pid = "test_output_dimensions"
    db.create_project(
        {
            "id": pid,
            "title": "Output dimensions",
            "source_type": "upload",
            "video_path": None,
            "prompt": "Test",
        }
    )
    try:
        updated = client.patch(
            f"/api/projects/{pid}/output-dimensions",
            json={"output_width": 1920, "output_height": 1080},
        )
        assert updated.status_code == 200
        assert updated.json()["output_width"] == 1920
        assert updated.json()["output_height"] == 1080

        invalid = client.patch(
            f"/api/projects/{pid}/output-dimensions",
            json={"output_width": 1081, "output_height": 1920},
        )
        assert invalid.status_code == 422
        invalid_area = client.patch(
            f"/api/projects/{pid}/output-dimensions",
            json={"output_width": 7680, "output_height": 7680},
        )
        assert invalid_area.status_code == 422

        persisted = db.get_project(pid)
        assert persisted is not None
        assert (persisted.output_width, persisted.output_height) == (1920, 1080)
    finally:
        db.delete_project(pid)


def test_ai_clip_proposal_apply_discard_undo_contract():
    db.init_db()
    pid = "test_ai_clip_proposal"
    project = db.create_project(
        {
            "id": pid,
            "title": "AI proposal",
            "source_type": "upload",
            "video_path": None,
            "duration": 30,
            "prompt": "Test",
            "overlap_threshold": 0.65,
        }
    )
    before = db.create_clip(
        pid,
        {"id": "proposal_api_before", "title": "Existing clip", "start_time": 2, "end_time": 12},
    )
    job = db.create_processing_job("proposal_api_job", pid, "reanalyze")
    proposed = ClipModel(
        id="proposal_api_after",
        project_id=pid,
        layer_index=0,
        title="Suggested clip",
        start_time=10,
        end_time=25,
    )
    proposal = db.create_ai_proposal(pid, job.id, [proposed], 2, "Only one candidate was valid.")
    try:
        detail = client.get(f"/api/projects/{pid}")
        assert detail.status_code == 200
        assert detail.json()["project"]["overlap_threshold"] == 0.65
        assert detail.json()["ai_proposals"][0]["id"] == proposal.id
        assert [clip["id"] for clip in detail.json()["clips"]] == [before.id]

        applied = client.post(f"/api/projects/{pid}/proposals/{proposal.id}/apply")
        assert applied.status_code == 200
        assert applied.json()["proposal"]["status"] == "applied"
        assert [clip["id"] for clip in applied.json()["clips"]] == [proposed.id]

        undone = client.post(f"/api/projects/{pid}/proposals/{proposal.id}/undo")
        assert undone.status_code == 200
        assert undone.json()["proposal"]["status"] == "undone"
        assert [clip["id"] for clip in undone.json()["clips"]] == [before.id]

        discardable = db.create_ai_proposal(pid, job.id, [proposed], 2, None)
        discarded = client.post(f"/api/projects/{pid}/proposals/{discardable.id}/discard")
        assert discarded.status_code == 200
        assert discarded.json()["proposal"]["status"] == "discarded"
        assert [clip["id"] for clip in discarded.json()["clips"]] == [before.id]

        invalid_threshold = client.post(
            "/api/projects/youtube",
            json={"url": "https://youtu.be/example", "overlap_threshold": 0.99},
        )
        assert invalid_threshold.status_code == 422
        assert db.get_project(pid).overlap_threshold == 0.65
    finally:
        db.delete_project(pid)


def test_caption_cues_are_initialized_edited_and_persisted_separately():
    db.init_db()
    pid = "test_caption_cues"
    db.create_project(
        {
            "id": pid,
            "title": "Caption cues",
            "source_type": "upload",
            "video_path": None,
            "duration": 30,
            "prompt": "Test",
        }
    )
    original = TranscriptData(
        project_id=pid,
        full_text="Original transcript",
        words=[WordToken(id=0, start=1, end=2, text="Original")],
    )
    db.save_transcript(original)
    try:
        detail = client.get(f"/api/projects/{pid}")
        assert detail.status_code == 200
        assert detail.json()["caption_cues"] == [
            {"id": 0, "start": 1.0, "end": 2.0, "text": "Original"}
        ]

        updated = client.put(
            f"/api/projects/{pid}/captions",
            json={
                "cues": [
                    {"id": 0, "start": 1.25, "end": 2.5, "text": "Edited phrase"},
                    {"start": 4.0, "end": 5.0, "text": "Added caption"},
                ]
            },
        )
        assert updated.status_code == 200
        assert [cue["text"] for cue in updated.json()] == ["Edited phrase", "Added caption"]
        assert updated.json()[1]["id"] is not None
        assert db.get_transcript(pid).full_text == "Original transcript"

        invalid = client.put(
            f"/api/projects/{pid}/captions",
            json={"cues": [{"start": 29.0, "end": 31.0, "text": "Outside source"}]},
        )
        assert invalid.status_code == 422
        assert [cue.text for cue in db.list_caption_cues(pid)] == [
            "Edited phrase",
            "Added caption",
        ]

        cleared = client.put(f"/api/projects/{pid}/captions", json={"cues": []})
        assert cleared.status_code == 200
        reopened = client.get(f"/api/projects/{pid}")
        assert reopened.status_code == 200
        assert reopened.json()["caption_cues"] == []
        assert db.get_transcript(pid).full_text == "Original transcript"
    finally:
        db.delete_project(pid)


def test_asset_upload_placement_preview_metadata_and_project_scope(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "STORAGE_DIR", tmp_path / "asset-storage")
    db.init_db()
    monkeypatch.setattr(
        assets_service,
        "probe_media",
        lambda _path: {
            "duration": 12.0,
            "width": 640,
            "height": 360,
            "fps": 30.0,
            "has_audio": True,
        },
    )
    pid = "asset_api_project"
    db.create_project(
        {
            "id": pid,
            "title": "Asset API",
            "source_type": "upload",
            "video_path": None,
            "duration": 60.0,
            "prompt": "Test",
        }
    )
    try:
        uploaded = client.post(
            f"/api/projects/{pid}/assets",
            files=[("files", ("broll.mp4", b"test-media", "video/mp4"))],
        )
        assert uploaded.status_code == 200
        asset = uploaded.json()[0]
        assert asset["asset_type"] == "footage"
        assert asset["filename"] == "broll.mp4"
        assert "path" not in asset

        fetched = client.get(asset["asset_url"])
        assert fetched.status_code == 200
        assert fetched.content == b"test-media"
        assert client.get(f"/api/projects/other_project/assets/{asset['id']}/file").status_code == 404

        updated_asset = client.patch(
            f"/api/projects/{pid}/assets/{asset['id']}",
            json={"description": "A close-up shot"},
        )
        assert updated_asset.status_code == 200
        assert updated_asset.json()["description"] == "A close-up shot"

        placement_response = client.post(
            f"/api/projects/{pid}/asset-placements",
            json={
                "asset_id": asset["id"],
                "start_time": 10,
                "end_time": 16,
                "asset_start_time": 2,
                "canvas_x": 0.1,
                "canvas_y": 0.2,
                "canvas_width": 0.5,
                "canvas_height": 0.4,
            },
        )
        assert placement_response.status_code == 200
        placement = placement_response.json()
        assert placement["asset_type"] == "footage"
        assert placement["asset_url"] == asset["asset_url"]
        assert placement["track_id"] == 0

        overlapping = client.post(
            f"/api/projects/{pid}/asset-placements",
            json={
                "asset_id": asset["id"],
                "start_time": 12,
                "end_time": 14,
                "asset_start_time": 0,
                "canvas_x": 0.1,
                "canvas_y": 0.2,
                "canvas_width": 0.5,
                "canvas_height": 0.4,
            },
        )
        assert overlapping.status_code == 200
        assert overlapping.json()["track_id"] == 1

        invalid = client.patch(
            f"/api/projects/{pid}/asset-placements/{placement['id']}",
            json={"end_time": 61},
        )
        assert invalid.status_code == 422
        assert db.get_asset_placement(placement["id"], pid).end_time == 16
        invalid_transform = client.patch(
            f"/api/projects/{pid}/asset-placements/{placement['id']}",
            json={"canvas_x": 0.8},
        )
        assert invalid_transform.status_code == 422
        assert db.get_asset_placement(placement["id"], pid).canvas_x == 0.1

        detail = client.get(f"/api/projects/{pid}")
        assert detail.status_code == 200
        assert len(detail.json()["assets"]) == 1
        assert len(detail.json()["asset_placements"]) == 2

        deleted = client.delete(f"/api/projects/{pid}/assets/{asset['id']}")
        assert deleted.status_code == 200
        assert db.get_project_asset(asset["id"]) is None
        assert db.get_asset_placement(placement["id"], pid) is None
    finally:
        db.delete_project(pid)


def test_supplementary_assets_are_persisted_before_initial_processing(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "STORAGE_DIR", tmp_path / "initial-assets-storage")
    db.init_db()
    monkeypatch.setattr(
        assets_service,
        "probe_media",
        lambda _path: {
            "duration": 8.0,
            "width": 320,
            "height": 240,
            "fps": 30.0,
            "has_audio": True,
        },
    )

    async def no_op_pipeline(_project_id, _job_id):
        return None

    monkeypatch.setattr(projects_api, "run_processing_pipeline", no_op_pipeline)
    response = client.post(
        "/api/projects/upload",
        data={"prompt": "Make a short"},
        files=[
            ("file", ("primary.mp4", b"source", "video/mp4")),
            ("supplemental_files", ("overlay.png", b"image", "image/png")),
        ],
    )
    assert response.status_code == 200
    project_id = response.json()["project"]["id"]
    try:
        detail = client.get(f"/api/projects/{project_id}")
        assert detail.status_code == 200
        assert [asset["filename"] for asset in detail.json()["assets"]] == ["overlay.png"]
        assert detail.json()["project"]["video_path"].endswith(".mp4")
    finally:
        client.delete(f"/api/projects/{project_id}")


def test_youtube_initial_assets_use_multipart_creation_route(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "STORAGE_DIR", tmp_path / "youtube-assets-storage")
    db.init_db()
    monkeypatch.setattr(
        assets_service,
        "probe_media",
        lambda _path: {
            "duration": 3.0,
            "width": 320,
            "height": 240,
            "fps": 30.0,
            "has_audio": False,
        },
    )

    async def no_op_pipeline(_project_id, _job_id):
        return None

    monkeypatch.setattr(projects_api, "run_processing_pipeline", no_op_pipeline)
    response = client.post(
        "/api/projects/youtube/with-assets",
        data={"payload_json": '{"url":"https://youtu.be/example"}'},
        files=[("supplemental_files", ("opening.mp4", b"b-roll", "video/mp4"))],
    )
    assert response.status_code == 200
    project_id = response.json()["project"]["id"]
    try:
        detail = client.get(f"/api/projects/{project_id}")
        assert detail.status_code == 200
        assert detail.json()["project"]["source_type"] == "youtube"
        assert detail.json()["assets"][0]["asset_type"] == "footage"
    finally:
        client.delete(f"/api/projects/{project_id}")


def test_initial_asset_upload_accepts_realistic_image_and_preserves_probe_suffix(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(config, "STORAGE_DIR", tmp_path / "phase-a-image-storage")
    db.init_db()
    async def no_op_pipeline(_project_id, _job_id):
        return None

    monkeypatch.setattr(projects_api, "run_processing_pipeline", no_op_pipeline)
    observed = {}

    def image_probe(path):
        observed["suffix"] = path.suffix
        assert path.name.endswith(".uploading.png")
        return {
            "duration": 0.0,
            "width": 640,
            "height": 360,
            "fps": 30.0,
            "has_audio": False,
        }

    monkeypatch.setattr(assets_service, "probe_media", image_probe)
    response = client.post(
        "/api/projects/upload",
        data={"prompt": "Make a short"},
        files=[
            ("file", ("primary.mp4", b"source", "video/mp4")),
            ("supplemental_files", ("overlay.png", b"png-content", "image/png")),
        ],
    )
    assert response.status_code == 200
    project_id = response.json()["project"]["id"]
    assert observed["suffix"] == ".png"
    try:
        detail = client.get(f"/api/projects/{project_id}")
        assert detail.status_code == 200
        assert detail.json()["assets"][0]["asset_type"] == "image"
        assert detail.json()["assets"][0]["filename"] == "overlay.png"
        assert detail.json()["assets"][0]["width"] == 640
        assert detail.json()["assets"][0]["height"] == 360
    finally:
        client.delete(f"/api/projects/{project_id}")
