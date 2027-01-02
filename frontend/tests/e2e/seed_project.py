from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


repo_root = Path(__file__).resolve().parents[3]
backend_dir = repo_root / "backend"
sys.path.insert(0, str(backend_dir))

from app import db  # noqa: E402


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
