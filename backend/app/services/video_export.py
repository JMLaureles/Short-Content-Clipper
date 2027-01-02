from __future__ import annotations

import subprocess
import threading
from pathlib import Path
from typing import Callable

from ..config import resolve_ffmpeg, settings
from ..models import (
    AssetPlacementModel,
    ClipModel,
    ProjectAssetModel,
    ProjectModel,
    TimeSegment,
    WordToken,
)
from .captions import compute_effective_segments, escape_ffmpeg_filter_path, generate_ass_subtitles
from .ingest import probe_media


def _build_reframe_filter(
    crop_mode: str, crop_x: float, output_width: int = 1080, output_height: int = 1920
) -> str:
    """Return FFmpeg filter fragment producing the requested output canvas."""
    # crop_x in [-1.0, 1.0]: -1 left, 0 center, +1 right
    offset_norm = (max(-1.0, min(1.0, float(crop_x))) + 1.0) / 2.0
    if crop_mode == "blur":
        return (
            "split=2[bg][fg];"
            f"[bg]scale={output_width}:{output_height}:force_original_aspect_ratio=increase,"
            f"crop={output_width}:{output_height},boxblur=25:5,eq=brightness=-0.12[bg_blur];"
            f"[fg]scale={output_width}:{output_height}:force_original_aspect_ratio=decrease[fg_fit];"
            "[bg_blur][fg_fit]overlay=(W-w)/2:(H-h)/2,setsar=1"
        )
    # Crop to the output canvas with horizontal framing pan.
    return (
        f"scale={output_width}:{output_height}:force_original_aspect_ratio=increase,"
        f"crop={output_width}:{output_height}:'(iw-{output_width})*{offset_norm:.4f}':'(ih-{output_height})/2',setsar=1"
    )


def _build_asset_export_command(
    ffmpeg: str,
    source_path: Path,
    output_path: Path,
    ass_path: Path,
    project: ProjectModel,
    clip: ClipModel,
    segments: list[TimeSegment],
    placements: list[tuple[AssetPlacementModel, ProjectAssetModel]],
) -> list[str]:
    total_duration = sum(segment.end - segment.start for segment in segments)
    source_has_audio = probe_media(source_path)["has_audio"]
    inputs = ["-i", str(source_path)]
    filters: list[str] = []
    video_segments: list[str] = []
    audio_segments: list[str] = []

    for index, segment in enumerate(segments):
        filters.append(
            f"[0:v]trim=start={segment.start:.3f}:end={segment.end:.3f},"
            f"setpts=PTS-STARTPTS[v{index}]"
        )
        video_segments.append(f"[v{index}]")
        if source_has_audio:
            filters.append(
                f"[0:a]atrim=start={segment.start:.3f}:end={segment.end:.3f},"
                f"asetpts=PTS-STARTPTS,volume={'0' if clip.muted else '1'}[a{index}]"
            )
            audio_segments.append(f"[a{index}]")

    if len(segments) == 1:
        filters.append(f"{video_segments[0]}null[vbase]")
        if source_has_audio:
            filters.append(f"{audio_segments[0]}anull[abase]")
    else:
        filters.append(
            f"{''.join(video_segments)}concat=n={len(segments)}:v=1:a=0[vbase]"
        )
        if source_has_audio:
            filters.append(
                f"{''.join(audio_segments)}concat=n={len(segments)}:v=0:a=1[abase]"
            )
    if not source_has_audio:
        filters.append(
            f"anullsrc=r=48000:cl=stereo,atrim=duration={total_duration:.3f}[abase]"
        )

    reframe = _build_reframe_filter(
        clip.crop_mode, clip.crop_x, project.output_width, project.output_height
    )
    filters.append(f"[vbase]{reframe}[reframed]")
    current_video = "reframed"
    output_cursor = 0.0
    overlay_index = 0
    audio_labels: list[str] = []
    next_input_index = 1

    for placement, asset in sorted(
        placements,
        key=lambda item: item[0].z_index,
    ):
        if not placement.enabled:
            continue
        input_index = next_input_index
        next_input_index += 1
        if asset.asset_type == "image":
            inputs.extend(
                [
                    "-loop",
                    "1",
                    "-framerate",
                    str(max(1, round(project.fps))),
                    "-t",
                    f"{total_duration:.3f}",
                    "-i",
                    asset.path,
                ]
            )
        else:
            inputs.extend(["-i", asset.path])

        output_cursor = 0.0
        for segment in segments:
            intersection_start = max(segment.start, placement.start_time)
            intersection_end = min(segment.end, placement.end_time)
            if intersection_end <= intersection_start:
                output_cursor += segment.end - segment.start
                continue
            duration = intersection_end - intersection_start
            offset = output_cursor + intersection_start - segment.start
            asset_start = placement.asset_start_time + intersection_start - placement.start_time

            if asset.asset_type in ("footage", "image"):
                width = max(2, round(project.output_width * placement.canvas_width))
                height = max(2, round(project.output_height * placement.canvas_height))
                overlay_label = f"assetv{overlay_index}"
                next_label = f"composed{overlay_index}"
                if asset.asset_type == "image":
                    trim = f"trim=duration={duration:.3f}"
                else:
                    trim = (
                        f"trim=start={asset_start:.3f}:end={asset_start + duration:.3f}"
                    )
                filters.append(
                    f"[{input_index}:v]{trim},setpts=PTS-STARTPTS+{offset:.3f}/TB,"
                    f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                    f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black@0,"
                    f"format=rgba,colorchannelmixer=aa={placement.opacity:.3f}[{overlay_label}]"
                )
                x = round(project.output_width * placement.canvas_x)
                y = round(project.output_height * placement.canvas_y)
                filters.append(
                    f"[{current_video}][{overlay_label}]overlay={x}:{y}:"
                    f"eof_action=pass:shortest=0:"
                    f"enable='between(t,{offset:.3f},{offset + duration:.3f})'[{next_label}]"
                )
                current_video = next_label
                overlay_index += 1
            elif asset.asset_type == "audio":
                audio_label = f"asseta{overlay_index}"
                delay_ms = max(0, round(offset * 1000))
                filters.append(
                    f"[{input_index}:a]atrim=start={asset_start:.3f}:"
                    f"end={asset_start + duration:.3f},asetpts=PTS-STARTPTS,"
                    f"volume={placement.volume:.3f},adelay={delay_ms}|{delay_ms}[{audio_label}]"
                )
                audio_labels.append(audio_label)
                overlay_index += 1
            output_cursor += segment.end - segment.start

    if audio_labels:
        mix_inputs = "[abase]" + "".join(f"[{label}]" for label in audio_labels)
        filters.append(
            f"{mix_inputs}amix=inputs={len(audio_labels) + 1}:duration=first:"
            "dropout_transition=0:normalize=0[aout]"
        )
    else:
        filters.append("[abase]anull[aout]")

    escaped_ass = escape_ffmpeg_filter_path(ass_path)
    filters.append(f"[{current_video}]ass='{escaped_ass}'[vout]")
    return [
        ffmpeg,
        "-y",
        *inputs,
        "-filter_complex",
        ";".join(filters),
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
        "-shortest",
        "-progress",
        "pipe:1",
        "-nostats",
        str(output_path),
    ]


def export_clip_mp4(
    project: ProjectModel,
    clip: ClipModel,
    words: list[WordToken],
    on_progress: Callable[[float, str], None] | None = None,
    captions_enabled: bool = True,
    asset_placements: list[tuple[AssetPlacementModel, ProjectAssetModel]] | None = None,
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

    ass_path = settings.subtitles_dir / f"{clip.id}.ass"
    generate_ass_subtitles(
        clip,
        words,
        ass_path,
        effective_segments=effective_segments,
        include_speech_captions=captions_enabled,
        output_width=project.output_width,
        output_height=project.output_height,
    )
    escaped_ass = escape_ffmpeg_filter_path(ass_path)

    output_path = settings.exports_dir / f"{project.id}_{clip.id}.mp4"
    output_path.parent.mkdir(parents=True, exist_ok=True)

    reframe_expr = _build_reframe_filter(
        clip.crop_mode, clip.crop_x, project.output_width, project.output_height
    )

    if asset_placements:
        cmd = _build_asset_export_command(
            ffmpeg,
            source_path,
            output_path,
            ass_path,
            project,
            clip,
            effective_segments,
            asset_placements,
        )
    elif len(effective_segments) == 1:
        seg = effective_segments[0]
        audio_filter = ",volume=0" if clip.muted else ""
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
            *(["-map", "0:a?", "-af", audio_filter[1:]] if clip.muted else ["-map", "0:a?"]),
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
                f"[0:a]atrim=start={seg.start:.3f}:end={seg.end:.3f},asetpts=PTS-STARTPTS,volume={'0' if clip.muted else '1'}[a{idx}]"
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
