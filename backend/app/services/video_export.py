from __future__ import annotations

import subprocess
import threading
from pathlib import Path
from typing import Callable

from ..config import resolve_ffmpeg, settings
from ..models import ClipModel, ProjectModel, TimeSegment, WordToken
from .captions import compute_effective_segments, escape_ffmpeg_filter_path, generate_ass_subtitles


def _even_dim(val: int) -> int:
    n = max(320, min(3840, int(val)))
    return n - (n % 2)


def _build_reframe_filter(
    crop_mode: str,
    crop_x: float,
    crop_y: float = 0.0,
    out_w: int = 1080,
    out_h: int = 1920,
) -> str:
    """Return FFmpeg filter fragment producing exact out_w x out_h video."""
    w = _even_dim(out_w)
    h = _even_dim(out_h)
    nx = (max(-1.0, min(1.0, float(crop_x))) + 1.0) / 2.0
    ny = (max(-1.0, min(1.0, float(crop_y))) + 1.0) / 2.0
    if crop_mode == "blur":
        return (
            "split=2[bg][fg];"
            f"[bg]scale={w}:{h}:force_original_aspect_ratio=increase,"
            f"crop={w}:{h},boxblur=25:5,eq=brightness=-0.12[bg_blur];"
            f"[fg]scale={w}:{h}:force_original_aspect_ratio=decrease[fg_fit];"
            "[bg_blur][fg_fit]overlay=(W-w)/2:(H-h)/2,setsar=1"
        )
    # Fill & crop with both horizontal (crop_x) and vertical (crop_y) pan
    return (
        f"scale={w}:{h}:force_original_aspect_ratio=increase,"
        f"crop={w}:{h}:'(iw-{w})*{nx:.4f}':'(ih-{h})*{ny:.4f}',setsar=1"
    )


def export_clip_mp4(
    project: ProjectModel,
    clip: ClipModel,
    words: list[WordToken],
    on_progress: Callable[[float, str], None] | None = None,
) -> Path:
    ffmpeg = resolve_ffmpeg()
    if not ffmpeg:
        raise RuntimeError(
            "FFmpeg was not found. Please install FFmpeg (e.g. `winget install Gyan.FFmpeg`)."
        )
    if not project.video_path or not Path(project.video_path).is_file():
        raise RuntimeError("Source video file is missing on disk.")

    source_path = Path(project.video_path)
    effective_segments: list[TimeSegment] = compute_effective_segments(clip, words)
    total_duration = sum(max(0.0, s.end - s.start) for s in effective_segments)
    if total_duration <= 0.1:
        raise RuntimeError("Clip duration is too short to export.")

    out_w = _even_dim(clip.output_width)
    out_h = _even_dim(clip.output_height)

    ass_path = settings.subtitles_dir / f"{clip.id}.ass"
    generate_ass_subtitles(
        clip,
        words,
        ass_path,
        effective_segments=effective_segments,
        output_width=out_w,
        output_height=out_h,
    )
    escaped_ass = escape_ffmpeg_filter_path(ass_path)

    output_path = settings.exports_dir / f"{project.id}_{clip.id}.mp4"
    output_path.parent.mkdir(parents=True, exist_ok=True)

    reframe_expr = _build_reframe_filter(clip.crop_mode, clip.crop_x, clip.crop_y, out_w, out_h)

    if len(effective_segments) == 1:
        seg = effective_segments[0]
        filter_complex = f"[0:v]{reframe_expr},ass='{escaped_ass}'[vout]"
        cmd = [
            ffmpeg,
            "-y",
            "-ss",
            f"{seg.start:.3f}",
            "-to",
            f"{seg.end:.3f}",
            "-i",
            str(source_path),
            "-filter_complex",
            filter_complex,
            "-map",
            "[vout]",
            "-map",
            "0:a?",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-progress",
            "pipe:1",
            "-nostats",
            str(output_path),
        ]
    else:
        # Trim & concatenate multiple segments (e.g., when auto-trim pauses is enabled)
        parts: list[str] = []
        concat_inputs: list[str] = []
        for idx, seg in enumerate(effective_segments):
            parts.append(
                f"[0:v]trim=start={seg.start:.3f}:end={seg.end:.3f},setpts=PTS-STARTPTS[v{idx}]"
            )
            parts.append(
                f"[0:a]atrim=start={seg.start:.3f}:end={seg.end:.3f},asetpts=PTS-STARTPTS[a{idx}]"
            )
            concat_inputs.append(f"[v{idx}][a{idx}]")

        concat_str = "".join(concat_inputs)
        parts.append(f"{concat_str}concat=n={len(effective_segments)}:v=1:a=1[vcat][aout]")
        parts.append(f"[vcat]{reframe_expr},ass='{escaped_ass}'[vout]")
        filter_complex = ";".join(parts)

        cmd = [
            ffmpeg,
            "-y",
            "-i",
            str(source_path),
            "-filter_complex",
            filter_complex,
            "-map",
            "[vout]",
            "-map",
            "[aout]",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-progress",
            "pipe:1",
            "-nostats",
            str(output_path),
        ]

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    # Drain stderr on a background thread to prevent Windows pipe buffer deadlocks
    stderr_chunks: list[str] = []

    def _drain_stderr() -> None:
        if proc.stderr is None:
            return
        for chunk in proc.stderr:
            stderr_chunks.append(chunk)

    stderr_thread = threading.Thread(target=_drain_stderr, daemon=True)
    stderr_thread.start()

    try:
        assert proc.stdout is not None
        for line in proc.stdout:
            line = line.strip()
            if line.startswith("out_time_us=") and on_progress:
                try:
                    us = int(line.split("=", 1)[1])
                    pct = min(99.0, max(0.0, (us / 1_000_000.0) / total_duration * 100.0))
                    on_progress(pct, f"Rendering MP4... {pct:.0f}%")
                except ValueError:
                    pass
        proc.wait()
        stderr_thread.join(timeout=5.0)
        stderr_text = "".join(stderr_chunks)
    except Exception:
        proc.kill()
        raise

    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg export failed: {(stderr_text or '').strip()[-600:]}")

    if on_progress:
        on_progress(100.0, "Export complete")
    return output_path
