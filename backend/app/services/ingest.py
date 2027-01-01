from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Callable

from ..config import resolve_ffmpeg, resolve_ffprobe, settings


ALLOWED_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"}


def probe_media(video_path: Path) -> dict:
    ffprobe = resolve_ffprobe()
    if not ffprobe:
        raise RuntimeError(
            "ffprobe was not found. Please install FFmpeg (e.g. `winget install Gyan.FFmpeg`)."
        )
    cmd = [
        ffprobe,
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(video_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {proc.stderr.strip() or 'Unknown error'}")

    data = json.loads(proc.stdout)
    fmt = data.get("format", {})
    streams = data.get("streams", [])

    duration = float(fmt.get("duration") or 0.0)
    width = 0
    height = 0
    fps = 30.0
    has_audio = False

    for stream in streams:
        codec_type = stream.get("codec_type")
        if codec_type == "video" and width == 0:
            width = int(stream.get("width") or 0)
            height = int(stream.get("height") or 0)
            avg_fr = stream.get("avg_frame_rate") or stream.get("r_frame_rate") or "30/1"
            try:
                num, den = avg_fr.split("/")
                if float(den) > 0:
                    fps = round(float(num) / float(den), 3)
            except Exception:
                fps = 30.0
            if duration <= 0 and stream.get("duration"):
                duration = float(stream["duration"])
        elif codec_type == "audio":
            has_audio = True

    return {
        "duration": duration,
        "width": width,
        "height": height,
        "fps": fps if fps > 0 else 30.0,
        "has_audio": has_audio,
    }


def download_youtube_video(
    url: str,
    project_id: str,
    on_progress: Callable[[float, str], None] | None = None,
) -> tuple[Path, str]:
    import yt_dlp

    ffmpeg_path = resolve_ffmpeg()
    output_template = str(settings.uploads_dir / f"{project_id}.%(ext)s")

    def progress_hook(d: dict) -> None:
        if not on_progress:
            return
        status = d.get("status")
        if status == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes") or 0
            pct = (downloaded / total * 100.0) if total else 0.0
            on_progress(pct, f"Downloading video... {pct:.0f}%")
        elif status == "finished":
            on_progress(100.0, "Finalizing downloaded video...")

    ydl_opts: dict = {
        "outtmpl": output_template,
        "noplaylist": True,
        "format": "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best[height<=1080]/best",
        "merge_output_format": "mp4",
        "quiet": True,
        "no_warnings": True,
        "progress_hooks": [progress_hook],
    }
    if ffmpeg_path:
        ydl_opts["ffmpeg_location"] = str(Path(ffmpeg_path).parent)

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)
            title = (info.get("title") or "YouTube Video").strip()
            filename = ydl.prepare_filename(info)
    except yt_dlp.utils.DownloadError as exc:
        raise RuntimeError(
            f"YouTube download failed: {exc}. Check that the URL is correct and the video is "
            "publicly accessible. Private or age-restricted videos may require authentication "
            "that this app does not configure; upload an authorized local copy instead, or "
            "retry if the issue was temporary."
        ) from exc

    candidate = Path(filename)
    mp4_candidate = settings.uploads_dir / f"{project_id}.mp4"
    if mp4_candidate.is_file():
        return mp4_candidate, title
    if candidate.is_file():
        return candidate, title

    matches = list(settings.uploads_dir.glob(f"{project_id}.*"))
    if not matches:
        raise RuntimeError("yt-dlp finished without creating a video file.")
    return matches[0], title
