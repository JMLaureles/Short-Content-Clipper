from __future__ import annotations

import subprocess
from pathlib import Path

from app.config import resolve_ffmpeg
from app.services.frames import extract_sampled_frames


def test_frame_extraction_returns_timestamps_respects_cap_and_cache(tmp_path):
    ffmpeg = resolve_ffmpeg()
    if not ffmpeg:
        raise AssertionError("FFmpeg is required for frame extraction tests.")
    video = tmp_path / "frames.mp4"
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc=size=160x284:rate=10",
            "-t",
            "6",
            "-pix_fmt",
            "yuv420p",
            str(video),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    frames = extract_sampled_frames(
        video,
        interval_seconds=1.0,
        max_frames=3,
        width=80,
        cache_dir=tmp_path / "frames",
        scene_interval_seconds=2.0,
    )
    assert len(frames) == 3
    assert all(0.0 <= frame.timestamp_seconds < 6.0 for frame in frames)
    assert all(frame.jpeg_bytes.startswith(b"\xff\xd8") for frame in frames)

    cached = extract_sampled_frames(
        video,
        interval_seconds=1.0,
        max_frames=3,
        width=80,
        cache_dir=tmp_path / "frames",
        scene_interval_seconds=2.0,
    )
    assert [(frame.timestamp_seconds, frame.jpeg_sha256) for frame in cached] == [
        (frame.timestamp_seconds, frame.jpeg_sha256) for frame in frames
    ]
