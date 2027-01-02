from __future__ import annotations

import hashlib
import json
import subprocess
from dataclasses import dataclass
from pathlib import Path

from ..config import resolve_ffmpeg, resolve_ffprobe


@dataclass(frozen=True)
class ExtractedFrame:
    timestamp_seconds: float
    jpeg_bytes: bytes
    jpeg_sha256: str


def _source_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _probe_duration(path: Path) -> float:
    ffprobe = resolve_ffprobe()
    if not ffprobe:
        return 0.0
    result = subprocess.run(
        [
            ffprobe,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "json",
            str(path),
        ],
        check=False,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        return 0.0
    try:
        return max(0.0, float(json.loads(result.stdout)["format"]["duration"]))
    except (KeyError, TypeError, ValueError, json.JSONDecodeError):
        return 0.0


def extract_sampled_frames(
    source_path: str | Path,
    *,
    interval_seconds: float = 2.0,
    max_frames: int = 24,
    width: int = 320,
    cache_dir: str | Path,
    scene_interval_seconds: float = 2.0,
) -> list[ExtractedFrame]:
    source = Path(source_path)
    if not source.is_file():
        raise RuntimeError(f"Frame source file is missing: {source}")
    interval = max(0.25, float(interval_seconds))
    cap = max(1, int(max_frames))
    width = max(64, int(width))
    cache = Path(cache_dir)
    cache.mkdir(parents=True, exist_ok=True)

    settings = {
        "interval": interval,
        "max_frames": cap,
        "width": width,
        "scene_interval": max(0.25, float(scene_interval_seconds)),
    }
    source_hash = _source_sha256(source)
    key = hashlib.sha256(
        json.dumps(settings, sort_keys=True).encode("utf-8") + source_hash.encode("ascii")
    ).hexdigest()
    frame_dir = cache / key
    frame_dir.mkdir(parents=True, exist_ok=True)
    manifest = frame_dir / "manifest.json"

    if manifest.is_file():
        try:
            entries = json.loads(manifest.read_text(encoding="utf-8"))
            frames: list[ExtractedFrame] = []
            for entry in entries:
                jpeg_path = frame_dir / str(entry["filename"])
                if not jpeg_path.is_file():
                    raise ValueError("Missing cached frame")
                jpeg_bytes = jpeg_path.read_bytes()
                if hashlib.sha256(jpeg_bytes).hexdigest() != entry["jpeg_sha256"]:
                    raise ValueError("Cached frame checksum mismatch")
                frames.append(
                    ExtractedFrame(
                        timestamp_seconds=float(entry["timestamp_seconds"]),
                        jpeg_bytes=jpeg_bytes,
                        jpeg_sha256=entry["jpeg_sha256"],
                    )
                )
            if frames:
                return frames[:cap]
        except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError):
            pass

    duration = _probe_duration(source)
    if duration <= 0:
        raise RuntimeError("Could not determine source video duration.")
    timestamps = [min(duration - 0.001, index * interval) for index in range(int(duration // interval) + 1)]
    timestamps = [timestamp for timestamp in timestamps if timestamp >= 0][:cap]
    if not timestamps:
        timestamps = [0.0]

    ffmpeg = resolve_ffmpeg()
    if not ffmpeg:
        raise RuntimeError("FFmpeg is required for frame extraction.")

    entries: list[dict] = []
    frames = []
    for index, timestamp in enumerate(timestamps):
        jpeg_path = frame_dir / f"{index:04d}.jpg"
        result = subprocess.run(
            [
                ffmpeg,
                "-y",
                "-ss",
                f"{timestamp:.3f}",
                "-i",
                str(source),
                "-frames:v",
                "1",
                "-vf",
                f"scale={width}:-2",
                "-q:v",
                "2",
                str(jpeg_path),
            ],
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if result.returncode != 0 or not jpeg_path.is_file():
            continue
        jpeg_bytes = jpeg_path.read_bytes()
        jpeg_hash = hashlib.sha256(jpeg_bytes).hexdigest()
        frames.append(
            ExtractedFrame(
                timestamp_seconds=timestamp,
                jpeg_bytes=jpeg_bytes,
                jpeg_sha256=jpeg_hash,
            )
        )
        entries.append(
            {
                "filename": jpeg_path.name,
                "timestamp_seconds": timestamp,
                "jpeg_sha256": jpeg_hash,
            }
        )
    manifest.write_text(json.dumps(entries), encoding="utf-8")
    return frames
