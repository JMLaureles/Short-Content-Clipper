from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from typing import Any

from .config import settings
from .models import (
    CaptionOverride,
    ClipModel,
    EditedWord,
    JobModel,
    ProjectModel,
    SocialMetadata,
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
                    fps REAL NOT NULL DEFAULT 30,
                    status TEXT NOT NULL DEFAULT 'created',
                    prompt TEXT NOT NULL,
                    provider TEXT NOT NULL DEFAULT 'ollama',
                    model TEXT NOT NULL DEFAULT 'qwen3.5:4b',
                    mode TEXT NOT NULL DEFAULT 'multi',
                    min_duration REAL NOT NULL DEFAULT 25,
                    max_duration REAL NOT NULL DEFAULT 60,
                    max_clips INTEGER NOT NULL DEFAULT 5,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS transcripts (
                    project_id TEXT PRIMARY KEY,
                    language TEXT NOT NULL DEFAULT 'en',
                    full_text TEXT NOT NULL DEFAULT '',
                    words_json TEXT NOT NULL DEFAULT '[]',
                    segments_json TEXT NOT NULL DEFAULT '[]',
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
                    crop_mode TEXT NOT NULL DEFAULT 'crop',
                    crop_x REAL NOT NULL DEFAULT 0.0,
                    crop_y REAL NOT NULL DEFAULT 0.0,
                    aspect_preset TEXT NOT NULL DEFAULT '9:16',
                    output_width INTEGER NOT NULL DEFAULT 1080,
                    output_height INTEGER NOT NULL DEFAULT 1920,
                    caption_template_id TEXT NOT NULL DEFAULT 'hormozi_pop',
                    caption_scale REAL NOT NULL DEFAULT 1.0,
                    caption_y_pct REAL NOT NULL DEFAULT 78.0,
                    caption_overrides_json TEXT NOT NULL DEFAULT '{}',
                    edited_words_json TEXT,
                    social_meta_json TEXT,
                    hook_enabled INTEGER NOT NULL DEFAULT 1,
                    hook_duration REAL NOT NULL DEFAULT 3.0,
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
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );
                """
            )
            # Safe idempotent migrations for existing v1 SQLite databases
            existing_cols = {
                r["name"] for r in conn.execute("PRAGMA table_info(clips)").fetchall()
            }
            migrations = [
                ("aspect_preset", "TEXT NOT NULL DEFAULT '9:16'"),
                ("output_width", "INTEGER NOT NULL DEFAULT 1080"),
                ("output_height", "INTEGER NOT NULL DEFAULT 1920"),
                ("crop_y", "REAL NOT NULL DEFAULT 0.0"),
                ("caption_scale", "REAL NOT NULL DEFAULT 1.0"),
                ("caption_y_pct", "REAL NOT NULL DEFAULT 78.0"),
                ("edited_words_json", "TEXT"),
                ("social_meta_json", "TEXT"),
            ]
            for col_name, col_def in migrations:
                if col_name not in existing_cols:
                    conn.execute(f"ALTER TABLE clips ADD COLUMN {col_name} {col_def}")
            conn.commit()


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
        fps=float(row["fps"] or 30.0),
        status=row["status"],
        prompt=row["prompt"],
        provider=row["provider"],
        model=row["model"],
        mode=row["mode"],
        min_duration=float(row["min_duration"] or 25.0),
        max_duration=float(row["max_duration"] or 60.0),
        max_clips=int(row["max_clips"] or 5),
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
    keys = row.keys()
    raw_edited = row["edited_words_json"] if "edited_words_json" in keys else None
    edited_words = (
        [EditedWord(**w) for w in json.loads(raw_edited)]
        if raw_edited
        else None
    )
    raw_social = row["social_meta_json"] if "social_meta_json" in keys else None
    social_meta = SocialMetadata(**json.loads(raw_social)) if raw_social else None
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
        aspect_preset=(row["aspect_preset"] if "aspect_preset" in keys else "9:16") or "9:16",
        output_width=int((row["output_width"] if "output_width" in keys else 1080) or 1080),
        output_height=int((row["output_height"] if "output_height" in keys else 1920) or 1920),
        crop_mode=row["crop_mode"] if row["crop_mode"] in ("crop", "blur") else "crop",
        crop_x=float(row["crop_x"]),
        crop_y=float((row["crop_y"] if "crop_y" in keys else 0.0) or 0.0),
        caption_template_id=row["caption_template_id"] or "hormozi_pop",
        caption_scale=float((row["caption_scale"] if "caption_scale" in keys else 1.0) or 1.0),
        caption_y_pct=float((row["caption_y_pct"] if "caption_y_pct" in keys else 78.0) or 78.0),
        caption_overrides=CaptionOverride(**raw_overrides),
        edited_words=edited_words,
        social_meta=social_meta,
        hook_enabled=bool(row["hook_enabled"]),
        hook_duration=float(row["hook_duration"] or 3.0),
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
                    mode, min_duration, max_duration, max_clips, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                INSERT INTO transcripts (project_id, language, full_text, words_json, segments_json)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(project_id) DO UPDATE SET
                    language = excluded.language,
                    full_text = excluded.full_text,
                    words_json = excluded.words_json,
                    segments_json = excluded.segments_json
                """,
                (
                    data.project_id,
                    data.language,
                    data.full_text,
                    json.dumps([w.model_dump() for w in data.words]),
                    json.dumps([s.model_dump() for s in data.segments]),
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
            )


def replace_project_clips(project_id: str, clips: list[dict[str, Any]]) -> list[ClipModel]:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            conn.execute("DELETE FROM clips WHERE project_id = ?", (project_id,))
            for idx, c in enumerate(clips):
                segs = c.get("segments") or [{"start": c["start_time"], "end": c["end_time"]}]
                conn.execute(
                    """
                    INSERT INTO clips (
                        id, project_id, layer_index, title, hook_text, reason, score,
                        segments_json, start_time, end_time, enabled, crop_mode, crop_x,
                        caption_template_id, caption_overrides_json, hook_enabled,
                        hook_duration, auto_trim_pauses, pause_threshold, export_path, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                        c.get("crop_mode", "crop"),
                        float(c.get("crop_x", 0.0)),
                        c.get("caption_template_id", "hormozi_pop"),
                        json.dumps(c.get("caption_overrides", {})),
                        1 if c.get("hook_enabled", True) else 0,
                        float(c.get("hook_duration", 3.0)),
                        1 if c.get("auto_trim_pauses", False) else 0,
                        float(c.get("pause_threshold", 0.75)),
                        c.get("export_path"),
                        now,
                    ),
                )
            conn.commit()
    return list_clips(project_id)


def create_clip(project_id: str, data: dict[str, Any]) -> ClipModel:
    now = utc_now_iso()
    with _lock:
        with _connect() as conn:
            row = conn.execute(
                "SELECT COALESCE(MAX(layer_index), -1) + 1 AS next_idx FROM clips WHERE project_id = ?",
                (project_id,),
            ).fetchone()
            layer_idx = int(row["next_idx"]) if row else 0
            segs = data.get("segments") or [{"start": data["start_time"], "end": data["end_time"]}]
            conn.execute(
                """
                INSERT INTO clips (
                    id, project_id, layer_index, title, hook_text, reason, score,
                    segments_json, start_time, end_time, enabled, aspect_preset,
                    output_width, output_height, crop_mode, crop_x, crop_y,
                    caption_template_id, caption_scale, caption_y_pct,
                    caption_overrides_json, edited_words_json, social_meta_json,
                    hook_enabled, hook_duration, auto_trim_pauses, pause_threshold,
                    export_path, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                    1 if data.get("enabled", True) else 0,
                    data.get("aspect_preset", "9:16"),
                    int(data.get("output_width", 1080)),
                    int(data.get("output_height", 1920)),
                    data.get("crop_mode", "crop"),
                    float(data.get("crop_x", 0.0)),
                    float(data.get("crop_y", 0.0)),
                    data.get("caption_template_id", "hormozi_pop"),
                    float(data.get("caption_scale", 1.0)),
                    float(data.get("caption_y_pct", 78.0)),
                    json.dumps(data.get("caption_overrides", {})),
                    json.dumps(data["edited_words"]) if data.get("edited_words") is not None else None,
                    json.dumps(data["social_meta"]) if data.get("social_meta") is not None else None,
                    1 if data.get("hook_enabled", True) else 0,
                    float(data.get("hook_duration", 3.0)),
                    1 if data.get("auto_trim_pauses", False) else 0,
                    float(data.get("pause_threshold", 0.75)),
                    None,
                    now,
                ),
            )
            conn.commit()
    clip = get_clip(data["id"])
    assert clip is not None
    return clip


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
        elif k == "edited_words":
            mapped["edited_words_json"] = (
                json.dumps([w.model_dump() if isinstance(w, EditedWord) else w for w in v])
                if v is not None
                else None
            )
        elif k == "social_meta":
            mapped["social_meta_json"] = (
                json.dumps(v.model_dump() if isinstance(v, SocialMetadata) else v)
                if v is not None
                else None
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


def create_job(job_id: str, project_id: str, kind: str, message: str = "Queued") -> JobModel:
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
            conn.commit()
            row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
            return _row_to_job(row)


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
