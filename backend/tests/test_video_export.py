import subprocess

import pytest

from app.config import resolve_ffmpeg, resolve_ffprobe
from app import config
from app.models import (
    AssetPlacementModel,
    ClipModel,
    ProjectAssetModel,
    ProjectModel,
    TimeSegment,
)
from app.services.video_export import _build_reframe_filter, export_clip_mp4


def test_reframe_filter_uses_custom_output_canvas():
    crop_filter = _build_reframe_filter("crop", 0.0, 1920, 1080)
    assert "scale=1920:1080:force_original_aspect_ratio=increase" in crop_filter
    assert "crop=1920:1080:" in crop_filter

    blur_filter = _build_reframe_filter("blur", 0.0, 1080, 1080)
    assert "scale=1080:1080:force_original_aspect_ratio=increase" in blur_filter
    assert "crop=1080:1080" in blur_filter


@pytest.mark.skipif(
    resolve_ffmpeg() is None or resolve_ffprobe() is None,
    reason="FFmpeg and ffprobe are required for an actual export test.",
)
def test_custom_output_dimensions_are_present_in_export(tmp_path):
    ffmpeg = resolve_ffmpeg()
    ffprobe = resolve_ffprobe()
    source = tmp_path / "source.mp4"
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=320x240:r=10",
            "-t",
            "1",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            str(source),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    project = ProjectModel(
        id="custom_export",
        title="Custom output",
        source_type="upload",
        video_path=str(source),
        output_width=640,
        output_height=360,
    )
    clip = ClipModel(
        id="custom_export_clip",
        project_id=project.id,
        layer_index=0,
        title="Test",
        start_time=0,
        end_time=1,
        hook_enabled=False,
    )

    exported = export_clip_mp4(project, clip, [])
    result = subprocess.run(
        [
            ffprobe,
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "csv=s=x:p=0",
            str(exported),
        ],
        check=True,
        capture_output=True,
        text=True,
    )

    assert result.stdout.strip() == "640x360"


@pytest.mark.skipif(
    resolve_ffmpeg() is None or resolve_ffprobe() is None,
    reason="FFmpeg and ffprobe are required for an actual asset export test.",
)
def test_supplementary_media_is_mapped_to_clip_time_and_mixed(tmp_path, monkeypatch):
    ffmpeg = resolve_ffmpeg()
    ffprobe = resolve_ffprobe()
    monkeypatch.setattr(config, "STORAGE_DIR", tmp_path / "asset-export-storage")
    config.settings.ensure_dirs()
    source = tmp_path / "source-with-audio.mp4"
    image_path = tmp_path / "still.png"
    footage_path = tmp_path / "supplementary.mp4"
    audio_path = tmp_path / "supplementary.wav"

    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:s=320x240:r=10",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000:duration=4",
            "-t",
            "4",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            str(source),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    subprocess.run(
        [ffmpeg, "-y", "-f", "lavfi", "-i", "color=c=red:s=80x80", "-frames:v", "1", str(image_path)],
        check=True,
        capture_output=True,
        text=True,
    )
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=green:s=160x90:r=10",
            "-t",
            "2",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            str(footage_path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=880:sample_rate=48000:duration=2",
            str(audio_path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )

    project = ProjectModel(
        id="asset_export",
        title="Asset export",
        source_type="upload",
        video_path=str(source),
        output_width=320,
        output_height=240,
    )
    clip = ClipModel(
        id="asset_export_clip",
        project_id=project.id,
        layer_index=0,
        title="Test",
        start_time=0,
        end_time=4,
        segments=[TimeSegment(start=0, end=2), TimeSegment(start=3, end=4)],
        hook_enabled=False,
    )
    image = ProjectAssetModel(
        id="still",
        project_id=project.id,
        asset_type="image",
        filename="still.png",
        mime_type="image/png",
        size_bytes=image_path.stat().st_size,
        path=str(image_path),
        asset_url="",
    )
    footage = ProjectAssetModel(
        id="broll",
        project_id=project.id,
        asset_type="footage",
        filename="broll.mp4",
        mime_type="video/mp4",
        size_bytes=footage_path.stat().st_size,
        duration=2,
        path=str(footage_path),
        asset_url="",
    )
    audio = ProjectAssetModel(
        id="music",
        project_id=project.id,
        asset_type="audio",
        filename="music.wav",
        mime_type="audio/wav",
        size_bytes=audio_path.stat().st_size,
        duration=2,
        path=str(audio_path),
        asset_url="",
    )

    def placement(asset, start, end, asset_start=0):
        return AssetPlacementModel(
            id=f"placement-{asset.id}",
            project_id=project.id,
            asset_id=asset.id,
            asset_type=asset.asset_type,
            filename=asset.filename,
            asset_url="",
            start_time=start,
            end_time=end,
            asset_start_time=asset_start,
            canvas_x=0.5,
            canvas_y=0.5,
            canvas_width=0.25,
            canvas_height=0.25,
        )

    exported = export_clip_mp4(
        project,
        clip,
        [],
        asset_placements=[
            (placement(image, 0.5, 1.5), image),
            (placement(footage, 3.2, 3.8), footage),
            (placement(audio, 3.0, 3.8), audio),
        ],
    )

    def pixel_at(timestamp):
        result = subprocess.run(
            [
                ffmpeg,
                "-v",
                "error",
                "-ss",
                str(timestamp),
                "-i",
                str(exported),
                "-frames:v",
                "1",
                "-vf",
                "crop=1:1:190:140,format=rgb24",
                "-f",
                "rawvideo",
                "-",
            ],
            check=True,
            capture_output=True,
        )
        return tuple(result.stdout[:3])

    red_pixel = pixel_at(0.8)
    green_pixel = pixel_at(2.4)
    assert red_pixel[0] > red_pixel[1] * 1.5
    assert green_pixel[1] > green_pixel[0] * 1.2

    streams = subprocess.run(
        [
            ffprobe,
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type",
            "-of",
            "csv=p=0",
            str(exported),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    assert "audio" in streams.stdout.splitlines()
