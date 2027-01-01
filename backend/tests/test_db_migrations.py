from __future__ import annotations

import sqlite3

from app import config, db


def _create_v1_database(path):
    with sqlite3.connect(path) as conn:
        conn.executescript(
            """
            CREATE TABLE projects (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, source_type TEXT NOT NULL,
                source_url TEXT, video_path TEXT, audio_path TEXT,
                duration REAL NOT NULL DEFAULT 0, width INTEGER NOT NULL DEFAULT 0,
                height INTEGER NOT NULL DEFAULT 0, fps REAL NOT NULL DEFAULT 30,
                status TEXT NOT NULL DEFAULT 'created', prompt TEXT NOT NULL,
                provider TEXT NOT NULL DEFAULT 'ollama', model TEXT NOT NULL DEFAULT 'qwen3.5:4b',
                mode TEXT NOT NULL DEFAULT 'multi', min_duration REAL NOT NULL DEFAULT 25,
                max_duration REAL NOT NULL DEFAULT 60, max_clips INTEGER NOT NULL DEFAULT 5,
                created_at TEXT NOT NULL
            );
            CREATE TABLE transcripts (
                project_id TEXT PRIMARY KEY, language TEXT NOT NULL DEFAULT 'en',
                full_text TEXT NOT NULL DEFAULT '', words_json TEXT NOT NULL DEFAULT '[]',
                segments_json TEXT NOT NULL DEFAULT '[]',
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );
            CREATE TABLE clips (
                id TEXT PRIMARY KEY, project_id TEXT NOT NULL, layer_index INTEGER NOT NULL DEFAULT 0,
                title TEXT NOT NULL, hook_text TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
                score INTEGER NOT NULL DEFAULT 75, segments_json TEXT NOT NULL DEFAULT '[]',
                start_time REAL NOT NULL, end_time REAL NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
                crop_mode TEXT NOT NULL DEFAULT 'crop', crop_x REAL NOT NULL DEFAULT 0,
                caption_template_id TEXT NOT NULL DEFAULT 'hormozi_pop',
                caption_overrides_json TEXT NOT NULL DEFAULT '{}', hook_enabled INTEGER NOT NULL DEFAULT 1,
                hook_duration REAL NOT NULL DEFAULT 3, auto_trim_pauses INTEGER NOT NULL DEFAULT 0,
                pause_threshold REAL NOT NULL DEFAULT 0.75, export_path TEXT,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );
            CREATE TABLE jobs (
                id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
                stage TEXT NOT NULL DEFAULT 'queued', progress REAL NOT NULL DEFAULT 0,
                message TEXT NOT NULL DEFAULT '', error TEXT, result_json TEXT,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );
            INSERT INTO projects (id, title, source_type, prompt, created_at, duration)
            VALUES ('legacy_project', 'Legacy', 'upload', 'keep', '2026-01-01', 42);
            INSERT INTO transcripts (project_id, language, full_text, words_json, segments_json)
            VALUES ('legacy_project', 'ja', '残す', '[]', '[]');
            INSERT INTO clips (id, project_id, title, start_time, end_time, updated_at)
            VALUES ('legacy_clip', 'legacy_project', 'Keep clip', 1, 10, '2026-01-01');
            INSERT INTO jobs (id, project_id, kind, status, created_at, updated_at)
            VALUES ('legacy_job', 'legacy_project', 'process', 'completed', '2026-01-01', '2026-01-01');
            """
        )


def test_v1_migration_is_idempotent_and_preserves_rows(tmp_path, monkeypatch):
    storage_dir = tmp_path / "legacy-storage"
    storage_dir.mkdir()
    monkeypatch.setattr(config, "STORAGE_DIR", storage_dir)
    _create_v1_database(config.settings.db_path)

    db.init_db()
    db.init_db()

    project = db.get_project("legacy_project")
    transcript = db.get_transcript("legacy_project")
    clips = db.list_clips("legacy_project")
    job = db.get_job("legacy_job")
    assert project is not None
    assert project.transcription_status == "completed"
    assert project.transcription_mode == "auto"
    assert (project.output_width, project.output_height) == (1080, 1920)
    assert project.overlap_threshold == 0.75
    assert project.captions_enabled is True
    assert transcript is not None and transcript.full_text == "残す"
    assert transcript.source_sha256 is None
    assert transcript.requested_mode is None
    assert len(clips) == 1 and clips[0].title == "Keep clip"
    assert job is not None and job.cancel_requested is False

    with sqlite3.connect(config.settings.db_path) as conn:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 6
        assert conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM transcripts").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM clips").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM jobs").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM ai_proposals").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM project_assets").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM asset_placements").fetchone()[0] == 0


def test_v6_custom_hook_values_survive_repeated_initialization(tmp_path, monkeypatch):
    storage_dir = tmp_path / "v6-storage"
    storage_dir.mkdir()
    monkeypatch.setattr(config, "STORAGE_DIR", storage_dir)
    db.init_db()
    project = db.create_project(
        {
            "id": "custom_hook_project",
            "title": "Custom hook",
            "source_type": "upload",
            "video_path": None,
            "duration": 30,
            "prompt": "keep custom settings",
        }
    )
    clip = db.create_clip(
        project.id,
        {
            "id": "custom_hook_clip",
            "title": "Custom",
            "start_time": 2,
            "end_time": 20,
            "hook_text": "Custom hook",
        },
    )
    db.update_clip(
        clip.id,
        hook_track_id=0,
        hook_visible=False,
        hook_start_time=0,
        hook_end_time=7,
        hook_canvas_x=0.0,
        hook_canvas_y=0.25,
        hook_canvas_width=0.45,
        hook_canvas_height=0.14,
        hook_rotation=-12.5,
    )

    db.init_db()
    db.init_db()

    saved = db.get_clip(clip.id)
    assert saved is not None
    assert saved.hook_track_id == 0
    assert saved.hook_visible is False
    assert saved.hook_start_time == 0
    assert saved.hook_end_time == 7
    assert saved.hook_canvas_x == 0.0
    assert saved.hook_canvas_y == 0.25
    assert saved.hook_canvas_width == 0.45
    assert saved.hook_canvas_height == 0.14
    assert saved.hook_rotation == -12.5
