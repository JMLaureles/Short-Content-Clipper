from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

from app import config  # noqa: E402
from app.config import resolve_ffmpeg  # noqa: E402
from app.models import ClipModel, ProjectModel, TimeSegment, WordToken  # noqa: E402
from app.services.captions import CAPTION_TEMPLATES  # noqa: E402
from app.services.video_export import export_clip_mp4  # noqa: E402


WORDS = [
    WordToken(id=0, start=1.0, end=1.3, text="caption"),
    WordToken(id=1, start=1.3, end=1.65, text="parity"),
    WordToken(id=2, start=1.65, end=2.1, text="fixture"),
]


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export the fixed caption-parity fixture and extract a real FFmpeg frame."
    )
    parser.add_argument("--output", type=Path, required=True, help="PNG path for the extracted frame")
    parser.add_argument(
        "--source-output",
        type=Path,
        help="Optional path to copy the solid-color source video for the browser fixture",
    )
    parser.add_argument("--time", type=float, default=1.4, help="Output time to extract")
    parser.add_argument("--width", type=int, default=540)
    parser.add_argument("--height", type=int, default=960)
    parser.add_argument("--template", choices=sorted(CAPTION_TEMPLATES), default="hormozi_pop")
    args = parser.parse_args()

    ffmpeg = resolve_ffmpeg()
    if not ffmpeg:
        raise RuntimeError("FFmpeg is required to generate the caption-parity frame.")
    if args.width < 2 or args.height < 2 or args.width % 2 or args.height % 2:
        raise ValueError("Output dimensions must be positive even numbers.")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="caption-parity-") as directory:
        temp = Path(directory)
        config.STORAGE_DIR = temp / "storage"
        config.settings.ensure_dirs()
        source = temp / "black-source.mp4"
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-f",
                "lavfi",
                "-i",
                f"color=c=0x808080:s={args.width}x{args.height}:r=30",
                "-t",
                "3",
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
            id="caption-parity",
            title="Caption parity fixture",
            source_type="upload",
            video_path=str(source),
            duration=3,
            width=args.width,
            height=args.height,
            output_width=args.width,
            output_height=args.height,
        )
        clip = ClipModel(
            id="caption-parity",
            project_id="caption-parity",
            layer_index=0,
            title="Caption parity fixture",
            start_time=0,
            end_time=3,
            segments=[TimeSegment(start=0, end=3)],
            hook_enabled=False,
            caption_template_id=args.template,
        )
        exported = export_clip_mp4(project, clip, WORDS)
        if args.source_output:
            args.source_output.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, args.source_output.resolve())
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-ss",
                str(args.time),
                "-i",
                str(exported),
                "-frames:v",
                "1",
                "-update",
                "1",
                "-vf",
                f"scale={args.width}:{args.height}",
                str(args.output.resolve()),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
    print(f"Exported frame written to {args.output.resolve()}")
    if args.source_output:
        print(f"Browser source video written to {args.source_output.resolve()}")


if __name__ == "__main__":
    main()
