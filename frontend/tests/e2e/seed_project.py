from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path


repo_root = Path(__file__).resolve().parents[3]
backend_dir = repo_root / "backend"
sys.path.insert(0, str(backend_dir))

from app import db  # noqa: E402
from app.models import CaptionCue  # noqa: E402


db.init_db()
storage_dir = Path(os.environ["CONTENT_CLIPPER_STORAGE_DIR"])
video_path = storage_dir / "uploads" / "e2e-seed.mp4"
video_path.parent.mkdir(parents=True, exist_ok=True)
subprocess.run(
    [
        "ffmpeg",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=360x640:rate=30",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=10",
        "-t",
        "10",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        str(video_path),
    ],
    check=True,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
)

project_id = "e2e-seed"
db.create_project(
    {
        "id": project_id,
        "title": "V2.1 Browser Seed",
        "source_type": "upload",
        "video_path": str(video_path),
        "duration": 10.0,
        "width": 360,
        "height": 640,
        "fps": 30.0,
        "status": "ready",
        "prompt": "E2E seed",
        "output_width": 540,
        "output_height": 960,
    }
)
db.create_clip(
    project_id,
    {
        "id": "e2e-clip",
        "title": "Seed Clip",
        "start_time": 0.0,
        "end_time": 10.0,
        "segments": [{"start": 0.0, "end": 10.0}],
        "hook_text": "Seed Hook",
    },
)
db.replace_caption_cues(
    project_id,
    [
        CaptionCue(id=0, start=1.0, end=4.0, text="First caption words"),
        CaptionCue(id=1, start=4.0, end=8.0, text="Next caption words"),
    ],
)
asset_path = storage_dir / "assets" / project_id / "e2e-seed.mp4"
asset_path.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(video_path, asset_path)
asset = db.create_project_asset(
    {
        "id": "e2e-footage",
        "project_id": project_id,
        "asset_type": "footage",
        "filename": "e2e-seed.mp4",
        "mime_type": "video/mp4",
        "size_bytes": video_path.stat().st_size,
        "duration": 10.0,
        "width": 360,
        "height": 640,
        "path": str(asset_path),
    }
)
db.create_asset_placement(
    project_id,
    asset.id,
    {
        "start_time": 1.0,
        "end_time": 4.0,
        "track_id": 0,
        "canvas_x": 0.35,
        "canvas_y": 0.35,
        "canvas_width": 0.3,
        "canvas_height": 0.3,
        "enabled": True,
    },
)
