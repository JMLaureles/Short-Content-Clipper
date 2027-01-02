from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from typing import Any

from .config import settings
from .models import (
    AssetPlacementModel,
    CaptionOverride,
    CaptionCue,
    AIEditProposal,
    ClipModel,
    JobModel,
    ProjectAssetModel,
    ProjectModel,
    TimeSegment,
    TranscriptData,
    TranscriptSegment,
    WordToken,
)


_lock = threading.RLock()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _connect() -> sqlite3.Connection:
    settings.ensure_dirs()
    conn = sqlite3.connect(str(settings.db_path), timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    with _lock:
        with _connect() as conn:
            old_user_version = int(
                conn.execute("PRAGMA user_version").fetchone()[0] or 0
            )
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    source_url TEXT,
                    video_path TEXT,
                    audio_path TEXT,
                    duration REAL NOT NULL DEFAULT 0,
                    width INTEGER NOT NULL DEFAULT 0,
                    height INTEGER NOT NULL DEFAULT 0,
                    output_width INTEGER NOT NULL DEFAULT 1080,
                    output_height INTEGER NOT NULL DEFAULT 1920,
                    fps REAL NOT NULL DEFAULT 30,
                    status TEXT NOT NULL DEFAULT 'created',
                    prompt TEXT NOT NULL,
                    provider TEXT NOT NULL DEFAULT 'ollama',
                    model TEXT NOT NULL DEFAULT 'qwen3.5:4b',
                    mode TEXT NOT NULL DEFAULT 'multi',
                    min_duration REAL NOT NULL DEFAULT 25,
                    max_duration REAL NOT NULL DEFAULT 60,
                    max_clips INTEGER NOT NULL DEFAULT 5,
                    transcription_mode TEXT NOT NULL DEFAULT 'auto',
                    transcription_language TEXT,
                    transcription_status TEXT NOT NULL DEFAULT 'pending',
                    captions_enabled INTEGER NOT NULL DEFAULT 1,
                    highlight_analysis_status TEXT NOT NULL DEFAULT 'pending',
                    analysis_mode TEXT NOT NULL DEFAULT 'transcript',
                    frame_interval_seconds REAL NOT NULL DEFAULT 2.0,
                    frame_max_count INTEGER NOT NULL DEFAULT 24,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS transcripts (
                    project_id TEXT PRIMARY KEY,
                    language TEXT NOT NULL DEFAULT 'en',
                    full_text TEXT NOT NULL DEFAULT '',
                    words_json TEXT NOT NULL DEFAULT '[]',
                    segments_json TEXT NOT NULL DEFAULT '[]',
                    source_sha256 TEXT,
                    requested_mode TEXT,
                    requested_language TEXT,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS caption_cues (
                    project_id TEXT NOT NULL,
                    cue_id INTEGER NOT NULL,
                    position INTEGER NOT NULL,
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    text TEXT NOT NULL,
                    visible INTEGER NOT NULL DEFAULT 1,
                    track_id INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (project_id, cue_id),
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS caption_tracks (
                    project_id TEXT PRIMARY KEY,
                    initialized_at TEXT NOT NULL,
                    next_cue_id INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS clips (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    layer_index INTEGER NOT NULL DEFAULT 0,
                    title TEXT NOT NULL,
                    hook_text TEXT NOT NULL DEFAULT '',
                    reason TEXT NOT NULL DEFAULT '',
                    score INTEGER NOT NULL DEFAULT 75,
                    segments_json TEXT NOT NULL DEFAULT '[]',
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    muted INTEGER NOT NULL DEFAULT 0,
                    crop_mode TEXT NOT NULL DEFAULT 'crop',
                    crop_x REAL NOT NULL DEFAULT 0.0,
                    caption_template_id TEXT NOT NULL DEFAULT 'hormozi_pop',
                    caption_overrides_json TEXT NOT NULL DEFAULT '{}',
                    hook_enabled INTEGER NOT NULL DEFAULT 1,
                    hook_duration REAL NOT NULL DEFAULT 3.0,
                    hook_track_id INTEGER NOT NULL DEFAULT 0,
                    hook_visible INTEGER NOT NULL DEFAULT 1,
                    hook_start_time REAL NOT NULL DEFAULT 0,
                    hook_end_time REAL NOT NULL DEFAULT 3,
                    hook_canvas_x REAL NOT NULL DEFAULT 0.1,
                    hook_canvas_y REAL NOT NULL DEFAULT 0.12,
                    hook_canvas_width REAL NOT NULL DEFAULT 0.8,
                    hook_canvas_height REAL NOT NULL DEFAULT 0.12,
                    hook_rotation REAL NOT NULL DEFAULT 0,
                    auto_trim_pauses INTEGER NOT NULL DEFAULT 0,
                    pause_threshold REAL NOT NULL DEFAULT 0.75,
                    export_path TEXT,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    status TEXT NOT NULL,
                    stage TEXT NOT NULL DEFAULT 'queued',
                    progress REAL NOT NULL DEFAULT 0,
                    message TEXT NOT NULL DEFAULT '',
                    error TEXT,
                    result_json TEXT,
                    cancel_requested INTEGER NOT NULL DEFAULT 0,
                    force_retranscribe INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS ai_proposals (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    source_job_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    status TEXT NOT NULL,
                    requested_clip_count INTEGER NOT NULL,
                    achieved_clip_count INTEGER NOT NULL,
                    shortfall_reason TEXT,
                    before_json TEXT NOT NULL,
                    after_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                    FOREIGN KEY (source_job_id) REFERENCES jobs(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS project_assets (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    asset_type TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    mime_type TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    duration REAL NOT NULL DEFAULT 0,
                    width INTEGER NOT NULL DEFAULT 0,
                    height INTEGER NOT NULL DEFAULT 0,
                    path TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS asset_placements (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    asset_id TEXT NOT NULL,
                    start_time REAL NOT NULL,
                    end_time REAL NOT NULL,
                    asset_start_time REAL NOT NULL DEFAULT 0,
                    volume REAL NOT NULL DEFAULT 1,
                    canvas_x REAL NOT NULL DEFAULT 0.35,
                    canvas_y REAL NOT NULL DEFAULT 0.35,
                    canvas_width REAL NOT NULL DEFAULT 0.3,
                    canvas_height REAL NOT NULL DEFAULT 0.3,
                    opacity REAL NOT NULL DEFAULT 1,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    track_id INTEGER NOT NULL DEFAULT 0,
                    z_index INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                    FOREIGN KEY (asset_id) REFERENCES project_assets(id) ON DELETE CASCADE
                );
                """
            )
            conn.execute("BEGIN IMMEDIATE")
            _ensure_column(conn, "projects", "transcription_mode", "TEXT NOT NULL DEFAULT 'auto'")
            _ensure_column(conn, "projects", "transcription_language", "TEXT")
            _ensure_column(conn, "projects", "transcription_status", "TEXT NOT NULL DEFAULT 'pending'")
            _ensure_column(conn, "projects", "captions_enabled", "INTEGER NOT NULL DEFAULT 1")
            _ensure_column(
                conn, "projects", "highlight_analysis_status", "TEXT NOT NULL DEFAULT 'pending'"
            )
            _ensure_column(conn, "projects", "output_width", "INTEGER NOT NULL DEFAULT 1080")
            _ensure_column(conn, "projects", "output_height", "INTEGER NOT NULL DEFAULT 1920")
            _ensure_column(conn, "projects", "overlap_threshold", "REAL NOT NULL DEFAULT 0.75")
            _ensure_column(conn, "projects", "analysis_mode", "TEXT NOT NULL DEFAULT 'transcript'")
            _ensure_column(conn, "projects", "frame_interval_seconds", "REAL NOT NULL DEFAULT 2.0")
            _ensure_column(conn, "projects", "frame_max_count", "INTEGER NOT NULL DEFAULT 24")
            _ensure_column(conn, "transcripts", "source_sha256", "TEXT")
            _ensure_column(conn, "transcripts", "requested_mode", "TEXT")
            _ensure_column(conn, "transcripts", "requested_language", "TEXT")
            _ensure_column(conn, "jobs", "cancel_requested", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "jobs", "force_retranscribe", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "asset_placements", "track_id", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "asset_placements", "z_index", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "caption_cues", "visible", "INTEGER NOT NULL DEFAULT 1")
            _ensure_column(conn, "caption_cues", "track_id", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "clips", "hook_track_id", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "clips", "hook_visible", "INTEGER NOT NULL DEFAULT 1")
            _ensure_column(conn, "clips", "hook_start_time", "REAL NOT NULL DEFAULT 0")
            _ensure_column(conn, "clips", "hook_end_time", "REAL NOT NULL DEFAULT 3")
            _ensure_column(conn, "clips", "hook_canvas_x", "REAL NOT NULL DEFAULT 0.1")
            _ensure_column(conn, "clips", "hook_canvas_y", "REAL NOT NULL DEFAULT 0.12")
            _ensure_column(conn, "clips", "hook_canvas_width", "REAL NOT NULL DEFAULT 0.8")
            _ensure_column(conn, "clips", "hook_canvas_height", "REAL NOT NULL DEFAULT 0.12")
            _ensure_column(conn, "clips", "hook_rotation", "REAL NOT NULL DEFAULT 0")
            _ensure_column(conn, "clips", "muted", "INTEGER NOT NULL DEFAULT 0")
            conn.execute(
                """
                UPDATE projects
                SET transcription_status = CASE
                    WHEN EXISTS (SELECT 1 FROM transcripts WHERE transcripts.project_id = projects.id)
                    THEN 'completed' ELSE 'pending' END
                WHERE transcription_status = 'pending'
                """
            )
            if old_user_version < 6:
                conn.execute(
                    """
                    UPDATE clips
                    SET hook_start_time = start_time,
                        hook_end_time = MIN(end_time, start_time + hook_duration)
                    WHERE (hook_start_time IS NULL OR hook_start_time = 0)
                      AND (hook_end_time IS NULL OR hook_end_time = 3)
                    """
                )
            conn.execute("PRAGMA user_version = 6")
            conn.commit()


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    columns = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in columns:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def _row_to_project(row: sqlite3.Row, clip_count: int = 0, latest_job_id: str | None = None) -> ProjectModel:
    pid = row["id"]
    return ProjectModel(
        id=pid,
        title=row["title"],
        source_type=row["source_type"],
        source_url=row["source_url"],
        video_path=row["video_path"],
        video_url=f"/api/projects/{pid}/video" if row["video_path"] else None,
        audio_path=row["audio_path"],
        duration=float(row["duration"] or 0.0),
        width=int(row["width"] or 0),
        height=int(row["height"] or 0),
        output_width=int(row["output_width"] or 1080),
        output_height=int(row["output_height"] or 1920),
        fps=float(row["fps"] or 30.0),
        status=row["status"],
        prompt=row["prompt"],
        provider=row["provider"],
        model=row["model"],
        mode=row["mode"],
        min_duration=float(row["min_duration"] or 25.0),
        max_duration=float(row["max_duration"] or 60.0),
        max_clips=int(row["max_clips"] or 5),
        overlap_threshold=float(row["overlap_threshold"] or 0.75),
        transcription_mode=row["transcription_mode"] or "auto",
        transcription_language=row["transcription_language"],
        transcription_status=row["transcription_status"] or "pending",
        captions_enabled=bool(row["captions_enabled"]),
        highlight_analysis_status=row["highlight_analysis_status"] or "pending",
        analysis_mode=row["analysis_mode"] if row["analysis_mode"] in ("transcript", "visual", "combined") else "transcript",
        frame_interval_seconds=float(row["frame_interval_seconds"] or 2.0),
        frame_max_count=int(row["frame_max_count"] or 24),
        created_at=row["created_at"],
        clip_count=clip_count,
        latest_job_id=latest_job_id,
    )


def _row_to_clip(row: sqlite3.Row) -> ClipModel:
    raw_segments = json.loads(row["segments_json"] or "[]")
    segments = [TimeSegment(**s) for s in raw_segments]
    if not segments:
        segments = [TimeSegment(start=float(row["start_time"]), end=float(row["end_time"]))]
    raw_overrides = json.loads(row["caption_overrides_json"] or "{}")
    return ClipModel(
        id=row["id"],
        project_id=row["project_id"],
        layer_index=int(row["layer_index"]),
        title=row["title"],
        hook_text=row["hook_text"] or "",
        reason=row["reason"] or "",
        score=int(row["score"]),
        segments=segments,
        start_time=float(row["start_time"]),
        end_time=float(row["end_time"]),
        enabled=bool(row["enabled"]),
        muted=bool(row["muted"]) if "muted" in row.keys() else False,
        crop_mode=row["crop_mode"] if row["crop_mode"] in ("crop", "blur") else "crop",
        crop_x=float(row["crop_x"]),
        caption_template_id=row["caption_template_id"] or "hormozi_pop",
        caption_overrides=CaptionOverride(**raw_overrides),
        hook_enabled=bool(row["hook_enabled"]),
        hook_duration=float(row["hook_duration"] or 3.0),
        hook_track_id=int(row["hook_track_id"]) if row["hook_track_id"] is not None else 0,
        hook_visible=bool(row["hook_visible"]),
        hook_start_time=float(row["hook_start_time"]) if row["hook_start_time"] is not None else float(row["start_time"]),
        hook_end_time=float(row["hook_end_time"]) if row["hook_end_time"] is not None else min(float(row["end_time"]), float(row["start_time"]) + 3.0),
        hook_canvas_x=float(row["hook_canvas_x"]) if row["hook_canvas_x"] is not None else 0.1,
        hook_canvas_y=float(row["hook_canvas_y"]) if row["hook_canvas_y"] is not None else 0.12,
        hook_canvas_width=float(row["hook_canvas_width"]) if row["hook_canvas_width"] is not None else 0.8,
        hook_canvas_height=float(row["hook_canvas_height"]) if row["hook_canvas_height"] is not None else 0.12,
        hook_rotation=float(row["hook_rotation"]) if row["hook_rotation"] is not None else 0.0,
        auto_trim_pauses=bool(row["auto_trim_pauses"]),
        pause_threshold=float(row["pause_threshold"] or 0.75),
        export_path=row["export_path"],
        export_url=f"/api/clips/{row['id']}/download" if row["export_path"] else None,
        updated_at=row["updated_at"],
    )


def _row_to_job(row: sqlite3.Row) -> JobModel:
    return JobModel(
        id=row["id"],
        project_id=row["project_id"],
        kind=row["kind"],
        status=row["status"],
        stage=row["stage"],
        progress=float(row["progress"] or 0.0),
        message=row["message"] or "",
        error=row["error"],
        result=json.loads(row["result_json"]) if row["result_json"] else None,
        cancel_requested=bool(row["cancel_requested"]),
        force_retranscribe=bool(row["force_retranscribe"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _row_to_ai_proposal(row: sqlite3.Row) -> AIEditProposal:
    return AIEditProposal(
        id=row["id"],
        project_id=row["project_id"],
        source_job_id=row["source_job_id"],
        kind=row["kind"],
        status=row["status"],
        requested_clip_count=int(row["requested_clip_count"]),
        achieved_clip_count=int(row["achieved_clip_count"]),
        shortfall_reason=row["shortfall_reason"],
        before_clips=[ClipModel.model_validate(c) for c in json.loads(row["before_json"])],
        after_clips=[ClipModel.model_validate(c) for c in json.loads(row["after_json"])],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _row_to_asset(row: sqlite3.Row) -> ProjectAssetModel:
    asset_id = row["id"]
    project_id = row["project_id"]
    return ProjectAssetModel(
        id=asset_id,
        project_id=project_id,
        asset_type=row["asset_type"],
        filename=row["filename"],
        description=row["description"] or "",
        mime_type=row["mime_type"],
        size_bytes=int(row["size_bytes"]),
        duration=float(row["duration"] or 0.0),
        width=int(row["width"] or 0),
        height=int(row["height"] or 0),
        path=row["path"],
        asset_url=f"/api/projects/{project_id}/assets/{asset_id}/file",
        created_at=row["created_at"],
    )


def _row_to_asset_placement(row: sqlite3.Row) -> AssetPlacementModel:
    asset_id = row["asset_id"]
    project_id = row["project_id"]
    return AssetPlacementModel(
        id=row["id"],
        project_id=project_id,
        asset_id=asset_id,
        asset_type=row["asset_type"],
        filename=row["filename"],
        asset_url=f"/api/projects/{project_id}/assets/{asset_id}/file",
        start_time=float(row["start_time"]),
        end_time=float(row["end_time"]),
        asset_start_time=float(row["asset_start_time"]),
        volume=float(row["volume"]),
        canvas_x=float(row["canvas_x"]),
        canvas_y=float(row["canvas_y"]),
        canvas_width=float(row["canvas_width"]),
        canvas_height=float(row["canvas_height"]),
        opacity=float(row["opacity"]),
        enabled=bool(row["enabled"]),
        track_id=int(row["track_id"] or 0),
        z_index=int(row["z_index"] or 0),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def create_project(data: dict[str, Any]) -> ProjectModel:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute(
                """
                INSERT INTO projects (
                    id, title, source_type, source_url, video_path, audio_path,
                    duration, width, height, fps, status, prompt, provider, model,
                    mode, min_duration, max_duration, max_clips, overlap_threshold, transcription_mode,
                    transcription_language, transcription_status, captions_enabled,
                    highlight_analysis_status, output_width, output_height,
                    analysis_mode, frame_interval_seconds, frame_max_count, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    data["id"],
                    data["title"],
                    data["source_type"],
                    data.get("source_url"),
                    data.get("video_path"),
                    data.get("audio_path"),
                    data.get("duration", 0.0),
                    data.get("width", 0),
                    data.get("height", 0),
                    data.get("fps", 30.0),
                    data.get("status", "created"),
                    data["prompt"],
                    data.get("provider", "ollama"),
                    data.get("model", settings.ollama_model),
                    data.get("mode", "multi"),
                    data.get("min_duration", 25.0),
                    data.get("max_duration", 60.0),
                    data.get("max_clips", 5),
                    data.get("overlap_threshold", 0.75),
                    data.get("transcription_mode", "auto"),
                    data.get("transcription_language"),
                    data.get("transcription_status", "pending"),
                    1 if data.get("captions_enabled", True) else 0,
                    data.get("highlight_analysis_status", "pending"),
                    data.get("output_width", 1080),
                    data.get("output_height", 1920),
                    data.get("analysis_mode", "transcript"),
                    float(data.get("frame_interval_seconds", 2.0)),
                    int(data.get("frame_max_count", 24)),
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM projects WHERE id = ?", (data["id"],)).fetchone()
            return _row_to_project(row)


def update_project(project_id: str, **fields: Any) -> ProjectModel | None:
    if not fields:
        return get_project(project_id)
    cols = ", ".join(f"{k} = ?" for k in fields)
    vals = list(fields.values()) + [project_id]
    with _lock:
        with _connect() as conn:
            conn.execute(f"UPDATE projects SET {cols} WHERE id = ?", vals)
            conn.commit()
    return get_project(project_id)


def get_project(project_id: str) -> ProjectModel | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
            if not row:
                return None
            count_row = conn.execute("SELECT COUNT(*) AS cnt FROM clips WHERE project_id = ?", (project_id,)).fetchone()
            job_row = conn.execute(
                "SELECT id FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
                (project_id,),
            ).fetchone()
            return _row_to_project(
                row,
                clip_count=int(count_row["cnt"]) if count_row else 0,
                latest_job_id=job_row["id"] if job_row else None,
            )


def list_projects() -> list[ProjectModel]:
    with _lock:
        with _connect() as conn:
            rows = conn.execute("SELECT * FROM projects ORDER BY created_at DESC").fetchall()
            result: list[ProjectModel] = []
            for row in rows:
                pid = row["id"]
                count_row = conn.execute("SELECT COUNT(*) AS cnt FROM clips WHERE project_id = ?", (pid,)).fetchone()
                job_row = conn.execute(
                    "SELECT id FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
                    (pid,),
                ).fetchone()
                result.append(
                    _row_to_project(
                        row,
                        clip_count=int(count_row["cnt"]) if count_row else 0,
                        latest_job_id=job_row["id"] if job_row else None,
                    )
                )
            return result


def create_project_asset(data: dict[str, Any]) -> ProjectAssetModel:
    asset_id = data["id"]
    project_id = data["project_id"]
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute(
                """
                INSERT INTO project_assets (
                    id, project_id, asset_type, filename, description, mime_type,
                    size_bytes, duration, width, height, path, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    asset_id,
                    project_id,
                    data["asset_type"],
                    data["filename"],
                    data.get("description", ""),
                    data["mime_type"],
                    int(data["size_bytes"]),
                    float(data.get("duration", 0.0)),
                    int(data.get("width", 0)),
                    int(data.get("height", 0)),
                    data["path"],
                    now,
                ),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM project_assets WHERE id = ?", (asset_id,)).fetchone()
            return _row_to_asset(row)


def get_project_asset(asset_id: str) -> ProjectAssetModel | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute(
                "SELECT * FROM project_assets WHERE id = ?", (asset_id,)
            ).fetchone()
            return _row_to_asset(row) if row else None


def list_project_assets(project_id: str) -> list[ProjectAssetModel]:
    with _lock:
        with _connect() as conn:
            rows = conn.execute(
                "SELECT * FROM project_assets WHERE project_id = ? ORDER BY created_at, id",
                (project_id,),
            ).fetchall()
            return [_row_to_asset(row) for row in rows]


def update_project_asset(asset_id: str, *, description: str) -> ProjectAssetModel | None:
    with _lock:
        with _connect() as conn:
            conn.execute(
                "UPDATE project_assets SET description = ? WHERE id = ?",
                (description, asset_id),
            )
            conn.commit()
    return get_project_asset(asset_id)


def delete_project_asset(project_id: str, asset_id: str) -> bool:
    with _lock:
        with _connect() as conn:
            cursor = conn.execute(
                "DELETE FROM project_assets WHERE id = ? AND project_id = ?",
                (asset_id, project_id),
            )
            conn.commit()
            return cursor.rowcount > 0


def list_asset_placements(project_id: str) -> list[AssetPlacementModel]:
    with _lock:
        with _connect() as conn:
            rows = conn.execute(
                """
                SELECT p.*, a.asset_type, a.filename
                FROM asset_placements p
                JOIN project_assets a ON a.id = p.asset_id
                WHERE p.project_id = ?
                ORDER BY p.start_time, p.created_at
                """,
                (project_id,),
            ).fetchall()
            return [_row_to_asset_placement(row) for row in rows]


def get_asset_placement(placement_id: str, project_id: str) -> AssetPlacementModel | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute(
                """
                SELECT p.*, a.asset_type, a.filename
                FROM asset_placements p
                JOIN project_assets a ON a.id = p.asset_id
                WHERE p.id = ? AND p.project_id = ?
                """,
                (placement_id, project_id),
            ).fetchone()
            return _row_to_asset_placement(row) if row else None


def create_asset_placement(
    project_id: str, asset_id: str, data: dict[str, Any]
) -> AssetPlacementModel:
    placement_id = uuid.uuid4().hex[:12]
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            asset = conn.execute(
                "SELECT id, asset_type FROM project_assets WHERE id = ? AND project_id = ?",
                (asset_id, project_id),
            ).fetchone()
            if asset is None:
                raise ValueError("Asset does not belong to this project.")
            track_id = int(data.get("track_id", 0))
            occupied = conn.execute(
                """
                SELECT p.track_id, p.start_time, p.end_time
                FROM asset_placements p
                JOIN project_assets a ON a.id = p.asset_id
                WHERE p.project_id = ? AND a.asset_type = ?
                """,
                (project_id, asset["asset_type"]),
            ).fetchall()
            if track_id == 0:
                track_id = 0
                while any(
                    int(row["track_id"]) == track_id
                    and float(row["start_time"]) < float(data["end_time"])
                    and float(row["end_time"]) > float(data["start_time"])
                    for row in occupied
                ):
                    track_id += 1
            elif any(
                int(row["track_id"]) == track_id
                and float(row["start_time"]) < float(data["end_time"])
                and float(row["end_time"]) > float(data["start_time"])
                for row in occupied
            ):
                raise ValueError("Placement overlaps another item on the requested track.")
            conn.execute(
                """
                INSERT INTO asset_placements (
                    id, project_id, asset_id, start_time, end_time, asset_start_time,
                    volume, canvas_x, canvas_y, canvas_width, canvas_height, opacity,
                    enabled, track_id, z_index, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
                """,
                (
                    placement_id,
                    project_id,
                    asset_id,
                    data["start_time"],
                    data["end_time"],
                    data.get("asset_start_time", 0.0),
                    data.get("volume", 1.0),
                    data.get("canvas_x", 0.35),
                    data.get("canvas_y", 0.35),
                    data.get("canvas_width", 0.3),
                    data.get("canvas_height", 0.3),
                    data.get("opacity", 1.0),
                    track_id,
                    int(data.get("z_index", 0)),
                    now,
                    now,
                ),
            )
            conn.commit()
    placement = get_asset_placement(placement_id, project_id)
    if placement is None:
        raise RuntimeError("Asset placement was not persisted.")
    return placement


def update_asset_placement(
    project_id: str, placement_id: str, **fields: Any
) -> AssetPlacementModel | None:
    allowed = {
        "start_time",
        "end_time",
        "asset_start_time",
        "volume",
        "canvas_x",
        "canvas_y",
        "canvas_width",
        "canvas_height",
        "opacity",
        "enabled",
        "track_id",
        "z_index",
    }
    mapped = {key: value for key, value in fields.items() if key in allowed}
    if not mapped:
        return get_asset_placement(placement_id, project_id)
    mapped["updated_at"] = utc_now_iso()
    if "enabled" in mapped:
        mapped["enabled"] = 1 if mapped["enabled"] else 0
    columns = ", ".join(f"{key} = ?" for key in mapped)
    values = list(mapped.values()) + [placement_id, project_id]
    with _lock:
        with _connect() as conn:
            existing = conn.execute(
                """
                SELECT p.*, a.asset_type
                FROM asset_placements p
                JOIN project_assets a ON a.id = p.asset_id
                WHERE p.id = ? AND p.project_id = ?
                """,
                (placement_id, project_id),
            ).fetchone()
            if existing and {"track_id", "start_time", "end_time"} & set(mapped):
                start = float(mapped.get("start_time", existing["start_time"]))
                end = float(mapped.get("end_time", existing["end_time"]))
                track = int(mapped.get("track_id", existing["track_id"]))
                conflicts = conn.execute(
                    """
                    SELECT p.id, p.start_time, p.end_time
                    FROM asset_placements p
                    JOIN project_assets a ON a.id = p.asset_id
                    WHERE p.project_id = ? AND p.id != ? AND p.track_id = ? AND a.asset_type = ?
                    """,
                    (project_id, placement_id, track, existing["asset_type"]),
                ).fetchall()
                if any(float(row["start_time"]) < end and float(row["end_time"]) > start for row in conflicts):
                    raise ValueError("Placement overlaps another item on the same track.")
            conn.execute(
                f"UPDATE asset_placements SET {columns} WHERE id = ? AND project_id = ?",
                values,
            )
            conn.commit()
    return get_asset_placement(placement_id, project_id)


def delete_asset_placement(project_id: str, placement_id: str) -> bool:
    with _lock:
        with _connect() as conn:
            cursor = conn.execute(
                "DELETE FROM asset_placements WHERE id = ? AND project_id = ?",
                (placement_id, project_id),
            )
            conn.commit()
            return cursor.rowcount > 0


def delete_project(project_id: str) -> bool:
    with _lock:
        with _connect() as conn:
            cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
            conn.commit()
            return cur.rowcount > 0


def save_transcript(data: TranscriptData) -> None:
    with _lock:
        with _connect() as conn:
            conn.execute(
                """
                INSERT INTO transcripts (
                    project_id, language, full_text, words_json, segments_json,
                    source_sha256, requested_mode, requested_language
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(project_id) DO UPDATE SET
                    language = excluded.language,
                    full_text = excluded.full_text,
                    words_json = excluded.words_json,
                    segments_json = excluded.segments_json,
                    source_sha256 = excluded.source_sha256,
                    requested_mode = excluded.requested_mode,
                    requested_language = excluded.requested_language
                """,
                (
                    data.project_id,
                    data.language,
                    data.full_text,
                    json.dumps([w.model_dump() for w in data.words]),
                    json.dumps([s.model_dump() for s in data.segments]),
                    data.source_sha256,
                    data.requested_mode,
                    data.requested_language,
                ),
            )
            conn.commit()


def get_transcript(project_id: str) -> TranscriptData | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute("SELECT * FROM transcripts WHERE project_id = ?", (project_id,)).fetchone()
            if not row:
                return None
            return TranscriptData(
                project_id=row["project_id"],
                language=row["language"],
                full_text=row["full_text"],
                words=[WordToken(**w) for w in json.loads(row["words_json"] or "[]")],
                segments=[TranscriptSegment(**s) for s in json.loads(row["segments_json"] or "[]")],
                source_sha256=row["source_sha256"],
                requested_mode=row["requested_mode"],
                requested_language=row["requested_language"],
            )


def list_caption_cues(project_id: str) -> list[CaptionCue]:
    with _lock:
        with _connect() as conn:
            rows = conn.execute(
                "SELECT cue_id, start_time, end_time, text, visible, track_id FROM caption_cues "
                "WHERE project_id = ? ORDER BY position, cue_id",
                (project_id,),
            ).fetchall()
            return [
                CaptionCue(
                    id=int(row["cue_id"]),
                    start=float(row["start_time"]),
                    end=float(row["end_time"]),
                    text=row["text"],
                )
                for row in rows
            ]


def ensure_caption_cues(
    project_id: str, fallback_cues: list[CaptionCue], *, initialize: bool
) -> list[CaptionCue]:
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            initialized = conn.execute(
                "SELECT 1 FROM caption_tracks WHERE project_id = ?", (project_id,)
            ).fetchone()
            if initialized:
                conn.commit()
                return list_caption_cues(project_id)
            if not initialize:
                conn.rollback()
                return []
            next_cue_id = max(
                (cue.id if cue.id is not None else position for position, cue in enumerate(fallback_cues)),
                default=-1,
            ) + 1
            conn.execute(
                "INSERT INTO caption_tracks (project_id, initialized_at, next_cue_id) "
                "VALUES (?, ?, ?)",
                (project_id, utc_now_iso(), next_cue_id),
            )
            for position, cue in enumerate(fallback_cues):
                cue_id = cue.id if cue.id is not None else position
                conn.execute(
                    """
                    INSERT INTO caption_cues (
                        project_id, cue_id, position, start_time, end_time, text, visible, track_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        project_id,
                        cue_id,
                        position,
                        cue.start,
                        cue.end,
                        cue.text.strip(),
                        1,
                        0,
                    ),
                )
            conn.commit()
    return list_caption_cues(project_id)


def ensure_caption_cues_from_transcript(
    project_id: str, transcript: TranscriptData | None
) -> list[CaptionCue]:
    cues: list[CaptionCue] = []
    if transcript:
        cues = [
            CaptionCue(id=word.id, start=word.start, end=word.end, text=word.text)
            for word in transcript.words
            if word.text.strip() and word.end > word.start
        ]
        if not cues:
            cues = [
                CaptionCue(id=segment.id, start=segment.start, end=segment.end, text=segment.text)
                for segment in transcript.segments
                if segment.text.strip() and segment.end > segment.start
            ]
    return ensure_caption_cues(project_id, cues, initialize=transcript is not None)


def replace_caption_cues(project_id: str, cues: list[CaptionCue]) -> list[CaptionCue]:
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            track = conn.execute(
                "SELECT next_cue_id FROM caption_tracks WHERE project_id = ?", (project_id,)
            ).fetchone()
            next_id = int(track["next_cue_id"]) if track else 0
            if not track:
                conn.execute(
                    "INSERT INTO caption_tracks (project_id, initialized_at, next_cue_id) "
                    "VALUES (?, ?, ?)",
                    (project_id, utc_now_iso(), next_id),
                )
            previous_cues = conn.execute(
                "SELECT cue_id, text FROM caption_cues WHERE project_id = ?", (project_id,)
            ).fetchall()
            next_texts = {cue.id: cue.text for cue in cues if cue.id is not None}
            changed_ids = {
                int(row["cue_id"])
                for row in previous_cues
                if next_texts.get(int(row["cue_id"])) != row["text"]
            }
            if changed_ids:
                clip_rows = conn.execute(
                    "SELECT id, caption_overrides_json FROM clips WHERE project_id = ?",
                    (project_id,),
                ).fetchall()
                for clip_row in clip_rows:
                    overrides = json.loads(clip_row["caption_overrides_json"] or "{}")
                    word_texts = overrides.get("word_texts", {})
                    for cue_id in changed_ids:
                        word_texts.pop(str(cue_id), None)
                    overrides["word_texts"] = word_texts
                    overrides["hidden_word_ids"] = [
                        cue_id
                        for cue_id in overrides.get("hidden_word_ids", [])
                        if int(cue_id) not in changed_ids
                    ]
                    conn.execute(
                        "UPDATE clips SET caption_overrides_json = ? WHERE id = ?",
                        (json.dumps(overrides), clip_row["id"]),
                    )
            conn.execute("DELETE FROM caption_cues WHERE project_id = ?", (project_id,))
            used_ids: set[int] = set()
            for position, cue in enumerate(cues):
                cue_id = cue.id
                if cue_id is None:
                    while next_id in used_ids:
                        next_id += 1
                    cue_id = next_id
                    next_id += 1
                if cue_id in used_ids:
                    conn.rollback()
                    raise ValueError("Caption cue IDs must be unique.")
                used_ids.add(cue_id)
                next_id = max(next_id, cue_id + 1)
                conn.execute(
                    """
                    INSERT INTO caption_cues (
                        project_id, cue_id, position, start_time, end_time, text, visible, track_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        project_id,
                        cue_id,
                        position,
                        cue.start,
                        cue.end,
                        cue.text.strip(),
                        1,
                        0,
                    ),
                )
            conn.execute(
                "UPDATE caption_tracks SET next_cue_id = ? WHERE project_id = ?",
                (next_id, project_id),
            )
            conn.commit()
    return list_caption_cues(project_id)


def restore_project_timeline(
    project_id: str,
    clips: list[ClipModel],
    caption_cues: list[CaptionCue],
    placements: list[AssetPlacementModel],
) -> tuple[list[ClipModel], list[CaptionCue], list[AssetPlacementModel], list[dict[str, str]]]:
    now = utc_now_iso()
    skipped: list[dict[str, str]] = []

    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            project_row = conn.execute(
                "SELECT duration FROM projects WHERE id = ?", (project_id,)
            ).fetchone()
            if project_row is None:
                conn.rollback()
                raise LookupError("Project not found.")
            duration = float(project_row["duration"])

            clip_ids = [clip.id for clip in clips]
            if len(clip_ids) != len(set(clip_ids)):
                conn.rollback()
                raise ValueError("Clip IDs must be unique.")
            if any(
                clip.project_id != project_id
                or clip.start_time < 0
                or clip.end_time <= clip.start_time
                or clip.end_time > duration
                or any(segment.start < 0 or segment.end <= segment.start or segment.end > duration for segment in clip.segments)
                for clip in clips
            ):
                conn.rollback()
                raise ValueError("Clips must belong to this project and fit its duration.")

            cue_ids = [cue.id for cue in caption_cues if cue.id is not None]
            if len(cue_ids) != len(set(cue_ids)):
                conn.rollback()
                raise ValueError("Caption cue IDs must be unique.")
            if any(
                cue.start < 0
                or cue.end <= cue.start
                or cue.end > duration
                for cue in caption_cues
            ):
                conn.rollback()
                raise ValueError("Caption cues must fit within the source duration.")

            kept_placements: list[AssetPlacementModel] = []
            for placement in placements:
                if placement.project_id != project_id:
                    conn.rollback()
                    raise ValueError("Placements must belong to this project.")
                asset_row = conn.execute(
                    "SELECT id, asset_type, filename FROM project_assets "
                    "WHERE id = ? AND project_id = ?",
                    (placement.asset_id, project_id),
                ).fetchone()
                if asset_row is None:
                    skipped.append(
                        {
                            "id": placement.id,
                            "asset_id": placement.asset_id,
                            "filename": placement.filename,
                        }
                    )
                    continue
                if (
                    placement.start_time < 0
                    or placement.end_time <= placement.start_time
                    or placement.end_time > duration
                    or placement.canvas_x + placement.canvas_width > 1
                    or placement.canvas_y + placement.canvas_height > 1
                ):
                    conn.rollback()
                    raise ValueError("Placements must fit within the project and output canvas.")
                kept_placements.append(placement)

            placement_ids = [placement.id for placement in kept_placements]
            if len(placement_ids) != len(set(placement_ids)):
                conn.rollback()
                raise ValueError("Placement IDs must be unique.")

            for index, placement in enumerate(kept_placements):
                for other in kept_placements[index + 1 :]:
                    if (
                        placement.track_id == other.track_id
                        and placement.start_time < other.end_time
                        and other.start_time < placement.end_time
                    ):
                        asset_type_row = conn.execute(
                            "SELECT asset_type FROM project_assets WHERE id = ?",
                            (placement.asset_id,),
                        ).fetchone()
                        other_type_row = conn.execute(
                            "SELECT asset_type FROM project_assets WHERE id = ?",
                            (other.asset_id,),
                        ).fetchone()
                        if (
                            asset_type_row
                            and other_type_row
                            and asset_type_row["asset_type"] == other_type_row["asset_type"]
                        ):
                            conn.rollback()
                            raise ValueError("Placements overlap another item on the same track.")

            conn.execute("DELETE FROM clips WHERE project_id = ?", (project_id,))
            for clip in clips:
                conn.execute(
                    """
                    INSERT INTO clips (
                        id, project_id, layer_index, title, hook_text, reason, score,
                        segments_json, start_time, end_time, enabled, muted, crop_mode, crop_x,
                        caption_template_id, caption_overrides_json, hook_enabled,
                        hook_duration, hook_track_id, hook_visible, hook_start_time, hook_end_time,
                        hook_canvas_x, hook_canvas_y, hook_canvas_width, hook_canvas_height,
                        hook_rotation, auto_trim_pauses, pause_threshold, export_path, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        clip.id,
                        project_id,
                        clip.layer_index,
                        clip.title,
                        clip.hook_text,
                        clip.reason,
                        clip.score,
                        json.dumps([segment.model_dump() for segment in clip.segments]),
                        clip.start_time,
                        clip.end_time,
                        1 if clip.enabled else 0,
                        1 if clip.muted else 0,
                        clip.crop_mode,
                        clip.crop_x,
                        clip.caption_template_id,
                        json.dumps(clip.caption_overrides.model_dump()),
                        1 if clip.hook_enabled else 0,
                        clip.hook_duration,
                        clip.hook_track_id,
                        1 if clip.hook_visible else 0,
                        clip.hook_start_time if clip.hook_start_time is not None else clip.start_time,
                        clip.hook_end_time
                        if clip.hook_end_time is not None
                        else min(clip.end_time, clip.start_time + clip.hook_duration),
                        clip.hook_canvas_x,
                        clip.hook_canvas_y,
                        clip.hook_canvas_width,
                        clip.hook_canvas_height,
                        clip.hook_rotation,
                        1 if clip.auto_trim_pauses else 0,
                        clip.pause_threshold,
                        clip.export_path,
                        now,
                    ),
                )

            conn.execute("DELETE FROM caption_cues WHERE project_id = ?", (project_id,))
            conn.execute(
                "INSERT OR IGNORE INTO caption_tracks (project_id, initialized_at, next_cue_id) "
                "VALUES (?, ?, ?)",
                (project_id, now, 0),
            )
            next_cue_id = 0
            for position, cue in enumerate(caption_cues):
                cue_id = cue.id if cue.id is not None else 0
                if cue.id is None:
                    while conn.execute(
                        "SELECT 1 FROM caption_cues WHERE project_id = ? AND cue_id = ?",
                        (project_id, next_cue_id),
                    ).fetchone():
                        next_cue_id += 1
                    cue_id = next_cue_id
                    next_cue_id += 1
                else:
                    next_cue_id = max(next_cue_id, cue_id + 1)
                conn.execute(
                    """
                    INSERT INTO caption_cues (
                        project_id, cue_id, position, start_time, end_time, text, visible, track_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (project_id, cue_id, position, cue.start, cue.end, cue.text.strip(), 1, 0),
                )
            conn.execute(
                "UPDATE caption_tracks SET next_cue_id = ? WHERE project_id = ?",
                (
                    max(next_cue_id, max((cue.id or 0 for cue in caption_cues), default=0) + 1),
                    project_id,
                ),
            )

            conn.execute("DELETE FROM asset_placements WHERE project_id = ?", (project_id,))
            for placement in kept_placements:
                conn.execute(
                    """
                    INSERT INTO asset_placements (
                        id, project_id, asset_id, start_time, end_time, asset_start_time,
                        volume, canvas_x, canvas_y, canvas_width, canvas_height, opacity,
                        enabled, track_id, z_index, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        placement.id,
                        project_id,
                        placement.asset_id,
                        placement.start_time,
                        placement.end_time,
                        placement.asset_start_time,
                        placement.volume,
                        placement.canvas_x,
                        placement.canvas_y,
                        placement.canvas_width,
                        placement.canvas_height,
                        placement.opacity,
                        1 if placement.enabled else 0,
                        placement.track_id,
                        placement.z_index,
                        placement.created_at or now,
                        now,
                    ),
                )
            conn.commit()

    restored_clips = list_clips(project_id)
    restored_cues = list_caption_cues(project_id)
    restored_placements = list_asset_placements(project_id)
    return restored_clips, restored_cues, restored_placements, skipped


def _replace_project_clips(
    conn: sqlite3.Connection,
    project_id: str,
    clips: list[dict[str, Any]],
    now: str,
) -> None:
    conn.execute("DELETE FROM clips WHERE project_id = ?", (project_id,))
    for idx, c in enumerate(clips):
        segs = c.get("segments") or [{"start": c["start_time"], "end": c["end_time"]}]
        conn.execute(
            """
            INSERT INTO clips (
                id, project_id, layer_index, title, hook_text, reason, score,
                segments_json, start_time, end_time, enabled, muted, crop_mode, crop_x,
                caption_template_id, caption_overrides_json, hook_enabled,
                hook_duration, hook_track_id, hook_visible, hook_start_time, hook_end_time,
                hook_canvas_x, hook_canvas_y, hook_canvas_width, hook_canvas_height,
                hook_rotation, auto_trim_pauses, pause_threshold, export_path, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                c["id"],
                project_id,
                idx,
                c["title"],
                c.get("hook_text", ""),
                c.get("reason", ""),
                int(c.get("score", 75)),
                json.dumps(segs),
                float(c["start_time"]),
                float(c["end_time"]),
                1 if c.get("enabled", True) else 0,
                1 if c.get("muted", False) else 0,
                c.get("crop_mode", "crop"),
                float(c.get("crop_x", 0.0)),
                c.get("caption_template_id", "hormozi_pop"),
                json.dumps(c.get("caption_overrides", {})),
                1 if c.get("hook_enabled", True) else 0,
                float(c.get("hook_duration", 3.0)),
                int(c.get("hook_track_id", 0)),
                1 if c.get("hook_visible", True) else 0,
                float(c["start_time"] if c.get("hook_start_time") is None else c["hook_start_time"]),
                float(
                    min(c["end_time"], c["start_time"] + c.get("hook_duration", 3.0))
                    if c.get("hook_end_time") is None
                    else c["hook_end_time"]
                ),
                float(c.get("hook_canvas_x", 0.1)),
                float(c.get("hook_canvas_y", 0.12)),
                float(c.get("hook_canvas_width", 0.8)),
                float(c.get("hook_canvas_height", 0.12)),
                float(c.get("hook_rotation", 0.0)),
                1 if c.get("auto_trim_pauses", False) else 0,
                float(c.get("pause_threshold", 0.75)),
                c.get("export_path"),
                now,
            ),
        )


def replace_project_clips(project_id: str, clips: list[dict[str, Any]]) -> list[ClipModel]:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            _replace_project_clips(conn, project_id, clips, now)
            conn.commit()
    return list_clips(project_id)


def _canonical_clip_state(clips: list[ClipModel]) -> str:
    state = []
    for clip in clips:
        item = clip.model_dump(
            exclude={
                "updated_at",
                "export_path",
                "export_url",
                "hook_track_id",
                "hook_visible",
                "hook_start_time",
                "hook_end_time",
                "hook_canvas_x",
                "hook_canvas_y",
                "hook_canvas_width",
                "hook_canvas_height",
                "hook_rotation",
            }
        )
        if not item["segments"]:
            item["segments"] = [{"start": item["start_time"], "end": item["end_time"]}]
        state.append(item)
    return json.dumps(state, sort_keys=True, separators=(",", ":"))


def create_ai_proposal(
    project_id: str,
    source_job_id: str,
    after_clips: list[ClipModel],
    requested_clip_count: int,
    shortfall_reason: str | None,
) -> AIEditProposal:
    if not 1 <= requested_clip_count <= 15:
        raise ValueError("Requested clip count must be between 1 and 15.")
    if not after_clips or len(after_clips) > requested_clip_count:
        raise ValueError("A clip replacement proposal must contain 1 to the requested number of clips.")
    after_ids = [clip.id for clip in after_clips]
    if len(after_ids) != len(set(after_ids)):
        raise ValueError("Proposal clip IDs must be unique.")
    proposal_id = uuid.uuid4().hex[:12]
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            project = conn.execute(
                "SELECT duration FROM projects WHERE id = ?", (project_id,)
            ).fetchone()
            job = conn.execute(
                "SELECT id FROM jobs WHERE id = ? AND project_id = ?",
                (source_job_id, project_id),
            ).fetchone()
            if project is None or job is None:
                conn.rollback()
                raise ValueError("Proposal project or source job no longer exists.")
            if any(
                clip.project_id != project_id
                or clip.start_time < 0
                or clip.end_time <= clip.start_time
                or clip.end_time > float(project["duration"])
                for clip in after_clips
            ):
                conn.rollback()
                raise ValueError("Proposal clips must belong to this project and fit its duration.")
            existing_rows = conn.execute(
                "SELECT * FROM clips WHERE project_id = ? ORDER BY layer_index ASC",
                (project_id,),
            ).fetchall()
            before_clips = [_row_to_clip(row) for row in existing_rows]
            proposal = AIEditProposal(
                id=proposal_id,
                project_id=project_id,
                source_job_id=source_job_id,
                kind="replace_clips",
                status="pending",
                requested_clip_count=requested_clip_count,
                achieved_clip_count=len(after_clips),
                shortfall_reason=shortfall_reason,
                before_clips=before_clips,
                after_clips=after_clips,
                created_at=now,
                updated_at=now,
            )
            conn.execute(
                """
                INSERT INTO ai_proposals (
                    id, project_id, source_job_id, kind, status,
                    requested_clip_count, achieved_clip_count, shortfall_reason,
                    before_json, after_json, created_at, updated_at
                ) VALUES (?, ?, ?, 'replace_clips', 'pending', ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    proposal_id,
                    project_id,
                    source_job_id,
                    requested_clip_count,
                    len(after_clips),
                    shortfall_reason,
                    json.dumps([clip.model_dump() for clip in proposal.before_clips]),
                    json.dumps([clip.model_dump() for clip in proposal.after_clips]),
                    now,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute(
                "SELECT * FROM ai_proposals WHERE id = ?", (proposal_id,)
            ).fetchone()
            return _row_to_ai_proposal(row)


def get_ai_proposal(proposal_id: str) -> AIEditProposal | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute(
                "SELECT * FROM ai_proposals WHERE id = ?", (proposal_id,)
            ).fetchone()
            return _row_to_ai_proposal(row) if row else None


def list_ai_proposals(project_id: str) -> list[AIEditProposal]:
    with _lock:
        with _connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM ai_proposals WHERE project_id = ?
                ORDER BY created_at DESC
                """,
                (project_id,),
            ).fetchall()
            return [_row_to_ai_proposal(row) for row in rows]


def apply_ai_proposal(
    project_id: str, proposal_id: str
) -> tuple[AIEditProposal, list[ClipModel]]:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT * FROM ai_proposals WHERE id = ? AND project_id = ?",
                (proposal_id, project_id),
            ).fetchone()
            if row is None:
                conn.rollback()
                raise LookupError("AI proposal not found.")
            proposal = _row_to_ai_proposal(row)
            if proposal.status != "pending":
                conn.rollback()
                raise ValueError(f"Cannot apply a proposal in '{proposal.status}' state.")
            current_rows = conn.execute(
                "SELECT * FROM clips WHERE project_id = ? ORDER BY layer_index ASC",
                (project_id,),
            ).fetchall()
            current_clips = [_row_to_clip(clip_row) for clip_row in current_rows]
            if _canonical_clip_state(current_clips) != _canonical_clip_state(proposal.before_clips):
                conn.rollback()
                raise ValueError("Project clips changed after this proposal was created; refresh and re-analyze.")
            project = conn.execute(
                "SELECT duration FROM projects WHERE id = ?", (project_id,)
            ).fetchone()
            if project is None:
                conn.rollback()
                raise LookupError("Project not found.")
            for clip in proposal.after_clips:
                if (
                    clip.project_id != project_id
                    or clip.start_time < 0
                    or clip.end_time <= clip.start_time
                    or clip.end_time > float(project["duration"])
                ):
                    conn.rollback()
                    raise ValueError("Proposal clips must belong to this project and fit its duration.")
            _replace_project_clips(
                conn,
                project_id,
                [clip.model_dump() for clip in proposal.after_clips],
                now,
            )
            conn.execute(
                "UPDATE ai_proposals SET status = 'applied', updated_at = ? WHERE id = ?",
                (now, proposal_id),
            )
            updated_rows = conn.execute(
                "SELECT * FROM clips WHERE project_id = ? ORDER BY layer_index ASC",
                (project_id,),
            ).fetchall()
            updated_clips = [_row_to_clip(clip_row) for clip_row in updated_rows]
            updated_proposal_row = conn.execute(
                "SELECT * FROM ai_proposals WHERE id = ?", (proposal_id,)
            ).fetchone()
            if updated_proposal_row is None:
                conn.rollback()
                raise RuntimeError("Applied proposal disappeared during its transaction.")
            updated_proposal = _row_to_ai_proposal(updated_proposal_row)
            conn.commit()
            return updated_proposal, updated_clips


def discard_ai_proposal(project_id: str, proposal_id: str) -> AIEditProposal:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT status FROM ai_proposals WHERE id = ? AND project_id = ?",
                (proposal_id, project_id),
            ).fetchone()
            if row is None:
                conn.rollback()
                raise LookupError("AI proposal not found.")
            if row["status"] != "pending":
                conn.rollback()
                raise ValueError(f"Cannot discard a proposal in '{row['status']}' state.")
            conn.execute(
                "UPDATE ai_proposals SET status = 'discarded', updated_at = ? WHERE id = ?",
                (now, proposal_id),
            )
            updated_row = conn.execute(
                "SELECT * FROM ai_proposals WHERE id = ?", (proposal_id,)
            ).fetchone()
            if updated_row is None:
                conn.rollback()
                raise RuntimeError("Discarded proposal disappeared during its transaction.")
            proposal = _row_to_ai_proposal(updated_row)
            conn.commit()
    return proposal


def undo_ai_proposal(
    project_id: str, proposal_id: str
) -> tuple[AIEditProposal, list[ClipModel]]:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT * FROM ai_proposals WHERE id = ? AND project_id = ?",
                (proposal_id, project_id),
            ).fetchone()
            if row is None:
                conn.rollback()
                raise LookupError("AI proposal not found.")
            proposal = _row_to_ai_proposal(row)
            if proposal.status != "applied":
                conn.rollback()
                raise ValueError(f"Cannot undo a proposal in '{proposal.status}' state.")
            current_rows = conn.execute(
                "SELECT * FROM clips WHERE project_id = ? ORDER BY layer_index ASC",
                (project_id,),
            ).fetchall()
            current_clips = [_row_to_clip(clip_row) for clip_row in current_rows]
            if _canonical_clip_state(current_clips) != _canonical_clip_state(proposal.after_clips):
                conn.rollback()
                raise ValueError("Project clips changed after the proposal was applied; undo would overwrite newer edits.")
            _replace_project_clips(
                conn,
                project_id,
                [clip.model_dump() for clip in proposal.before_clips],
                now,
            )
            conn.execute(
                "UPDATE ai_proposals SET status = 'undone', updated_at = ? WHERE id = ?",
                (now, proposal_id),
            )
            restored_rows = conn.execute(
                "SELECT * FROM clips WHERE project_id = ? ORDER BY layer_index ASC",
                (project_id,),
            ).fetchall()
            restored_clips = [_row_to_clip(clip_row) for clip_row in restored_rows]
            updated_proposal_row = conn.execute(
                "SELECT * FROM ai_proposals WHERE id = ?", (proposal_id,)
            ).fetchone()
            if updated_proposal_row is None:
                conn.rollback()
                raise RuntimeError("Undone proposal disappeared during its transaction.")
            updated_proposal = _row_to_ai_proposal(updated_proposal_row)
            conn.commit()
            return updated_proposal, restored_clips


def create_clip(project_id: str, data: dict[str, Any]) -> ClipModel:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            row = conn.execute(
                "SELECT COALESCE(MAX(layer_index), -1) + 1 AS next_idx FROM clips WHERE project_id = ?",
                (project_id,),
            ).fetchone()
            requested_layer = data.get("layer_index")
            layer_idx = int(
                requested_layer
                if requested_layer is not None
                else (row["next_idx"] if row else 0)
            )
            segs = data.get("segments") or [{"start": data["start_time"], "end": data["end_time"]}]
            conn.execute(
                """
                INSERT INTO clips (
                    id, project_id, layer_index, title, hook_text, reason, score,
                    segments_json, start_time, end_time, enabled, muted, crop_mode, crop_x,
                    caption_template_id, caption_overrides_json, hook_enabled,
                    hook_duration, hook_track_id, hook_visible, hook_start_time, hook_end_time,
                    hook_canvas_x, hook_canvas_y, hook_canvas_width, hook_canvas_height,
                    hook_rotation, auto_trim_pauses, pause_threshold, export_path, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    data["id"],
                    project_id,
                    layer_idx,
                    data["title"],
                    data.get("hook_text", ""),
                    data.get("reason", "Manually added clip"),
                    int(data.get("score", 80)),
                    json.dumps(segs),
                    float(data["start_time"]),
                    float(data["end_time"]),
                    1,
                    1 if data.get("muted", False) else 0,
                    data.get("crop_mode", "crop"),
                    float(data.get("crop_x", 0.0)),
                    data.get("caption_template_id", "hormozi_pop"),
                    json.dumps({}),
                    1,
                    3.0,
                    0,
                    1,
                    float(data["start_time"]),
                    float(min(data["end_time"], data["start_time"] + 3.0)),
                    0.1,
                    0.12,
                    0.8,
                    0.12,
                    0.0,
                    0,
                    0.75,
                    None,
                    now,
                ),
            )
            conn.commit()
    clip = get_clip(data["id"])
    assert clip is not None
    return clip


def split_clip(project_id: str, clip_id: str, split_time: float) -> tuple[ClipModel, ClipModel]:
    right_id = uuid.uuid4().hex[:12]
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT * FROM clips WHERE id = ? AND project_id = ?",
                (clip_id, project_id),
            ).fetchone()
            if row is None:
                raise LookupError("Clip not found.")
            clip = _row_to_clip(row)
            if len(clip.segments) != 1:
                raise ValueError("Only clips with one source segment can be split.")
            segment = clip.segments[0]
            if split_time <= segment.start + 0.2 or split_time >= segment.end - 0.2:
                raise ValueError("Split point must leave at least 0.2 seconds on both sides.")

            left_segments = json.dumps([{"start": segment.start, "end": split_time}])
            right_segments = json.dumps([{"start": split_time, "end": segment.end}])
            conn.execute(
                """
                UPDATE clips
                SET end_time = ?, segments_json = ?, export_path = NULL, updated_at = ?
                WHERE id = ? AND project_id = ?
                """,
                (split_time, left_segments, now, clip_id, project_id),
            )
            conn.execute(
                "UPDATE clips SET layer_index = layer_index + 1 "
                "WHERE project_id = ? AND layer_index > ?",
                (project_id, clip.layer_index),
            )
            conn.execute(
                """
                INSERT INTO clips (
                    id, project_id, layer_index, title, hook_text, reason, score,
                    segments_json, start_time, end_time, enabled, muted, crop_mode, crop_x,
                    caption_template_id, caption_overrides_json, hook_enabled,
                    hook_duration, auto_trim_pauses, pause_threshold, export_path, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
                """,
                (
                    right_id,
                    project_id,
                    clip.layer_index + 1,
                    f"{clip.title} (continued)",
                    "",
                    clip.reason,
                    clip.score,
                    right_segments,
                    split_time,
                    segment.end,
                    1 if clip.enabled else 0,
                    1 if clip.muted else 0,
                    clip.crop_mode,
                    clip.crop_x,
                    clip.caption_template_id,
                    json.dumps(clip.caption_overrides.model_dump()),
                    0,
                    clip.hook_duration,
                    1 if clip.auto_trim_pauses else 0,
                    clip.pause_threshold,
                    now,
                ),
            )
            conn.commit()
    left = get_clip(clip_id)
    right = get_clip(right_id)
    if left is None or right is None:
        raise RuntimeError("Split clips were not persisted.")
    return left, right


def list_clips(project_id: str) -> list[ClipModel]:
    with _lock:
        with _connect() as conn:
            rows = conn.execute(
                "SELECT * FROM clips WHERE project_id = ? ORDER BY layer_index ASC",
                (project_id,),
            ).fetchall()
            return [_row_to_clip(r) for r in rows]


def get_clip(clip_id: str) -> ClipModel | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
            return _row_to_clip(row) if row else None


def update_clip(clip_id: str, **fields: Any) -> ClipModel | None:
    if not fields:
        return get_clip(clip_id)
    mapped: dict[str, Any] = {"updated_at": utc_now_iso()}
    for k, v in fields.items():
        if k == "segments":
            mapped["segments_json"] = json.dumps(
                [s.model_dump() if isinstance(s, TimeSegment) else s for s in v]
            )
        elif k == "caption_overrides":
            mapped["caption_overrides_json"] = json.dumps(
                v.model_dump() if isinstance(v, CaptionOverride) else v
            )
        elif k in ("enabled", "hook_enabled", "auto_trim_pauses"):
            mapped[k] = 1 if v else 0
        else:
            mapped[k] = v

    cols = ", ".join(f"{k} = ?" for k in mapped)
    vals = list(mapped.values()) + [clip_id]
    with _lock:
        with _connect() as conn:
            conn.execute(f"UPDATE clips SET {cols} WHERE id = ?", vals)
            conn.commit()
    return get_clip(clip_id)


def delete_clip(clip_id: str) -> bool:
    with _lock:
        with _connect() as conn:
            cur = conn.execute("DELETE FROM clips WHERE id = ?", (clip_id,))
            conn.commit()
            return cur.rowcount > 0


def create_job(
    job_id: str,
    project_id: str,
    kind: str,
    message: str = "Queued",
    *,
    force_retranscribe: bool = False,
) -> JobModel:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute(
                """
                INSERT INTO jobs (
                    id, project_id, kind, status, stage, progress, message, error,
                    result_json, created_at, updated_at
                ) VALUES (?, ?, ?, 'queued', 'queued', 0, ?, NULL, NULL, ?, ?)
                """,
                (job_id, project_id, kind, message, now, now),
            )
            if force_retranscribe:
                conn.execute("UPDATE jobs SET force_retranscribe = 1 WHERE id = ?", (job_id,))
            conn.commit()
            row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
            return _row_to_job(row)


def create_processing_job(
    job_id: str,
    project_id: str,
    kind: str,
    message: str = "Queued",
    *,
    force_retranscribe: bool = False,
) -> JobModel:
    if kind not in ("process", "reanalyze"):
        raise ValueError("Only processing and reanalysis jobs use the processing lock.")
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            active = conn.execute(
                """
                SELECT id FROM jobs
                WHERE project_id = ? AND kind IN ('process', 'reanalyze')
                  AND status IN ('queued', 'running')
                LIMIT 1
                """,
                (project_id,),
            ).fetchone()
            if active:
                raise ValueError(f"Processing job {active['id']} is still active.")
            conn.execute(
                """
                INSERT INTO jobs (
                    id, project_id, kind, status, stage, progress, message, error,
                    result_json, cancel_requested, force_retranscribe, created_at, updated_at
                ) VALUES (?, ?, ?, 'queued', 'queued', 0, ?, NULL, NULL, 0, ?, ?, ?)
                """,
                (job_id, project_id, kind, message, 1 if force_retranscribe else 0, now, now),
            )
            row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
            conn.commit()
            return _row_to_job(row)


def request_job_cancellation(job_id: str) -> JobModel | None:
    with _lock:
        with _connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
            if not row:
                conn.rollback()
                return None
            if row["status"] in ("queued", "running") and row["kind"] in ("process", "reanalyze"):
                conn.execute(
                    "UPDATE jobs SET cancel_requested = 1, updated_at = ? WHERE id = ?",
                    (utc_now_iso(), job_id),
                )
            conn.commit()
    return get_job(job_id)


def update_job(
    job_id: str,
    *,
    status: str | None = None,
    stage: str | None = None,
    progress: float | None = None,
    message: str | None = None,
    error: str | None = None,
    result: dict[str, Any] | None = None,
) -> JobModel | None:
    fields: dict[str, Any] = {"updated_at": utc_now_iso()}
    if status is not None:
        fields["status"] = status
    if stage is not None:
        fields["stage"] = stage
    if progress is not None:
        fields["progress"] = max(0.0, min(100.0, float(progress)))
    if message is not None:
        fields["message"] = message
    if error is not None:
        fields["error"] = error
    if result is not None:
        fields["result_json"] = json.dumps(result)

    cols = ", ".join(f"{k} = ?" for k in fields)
    vals = list(fields.values()) + [job_id]
    with _lock:
        with _connect() as conn:
            conn.execute(f"UPDATE jobs SET {cols} WHERE id = ?", vals)
            conn.commit()
    return get_job(job_id)


def get_job(job_id: str) -> JobModel | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
            return _row_to_job(row) if row else None


def get_latest_job_for_project(project_id: str) -> JobModel | None:
    with _lock:
        with _connect() as conn:
            row = conn.execute(
                "SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
                (project_id,),
            ).fetchone()
            return _row_to_job(row) if row else None
