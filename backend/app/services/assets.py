from __future__ import annotations

import mimetypes
import uuid
from pathlib import Path
from typing import Literal

from fastapi import UploadFile

from .. import db
from ..config import settings
from ..models import ProjectAssetModel
from .ingest import probe_media


FOOTAGE_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg"}
MAX_ASSET_SIZE_BYTES = 1_000_000_000


def _asset_type_for_extension(
    extension: str,
) -> Literal["footage", "image", "audio"]:
    if extension in FOOTAGE_EXTENSIONS:
        return "footage"
    if extension in IMAGE_EXTENSIONS:
        return "image"
    if extension in AUDIO_EXTENSIONS:
        return "audio"
    raise ValueError(
        "Unsupported asset type. Use supplementary video, an image, or an audio file."
    )


async def store_project_asset(
    project_id: str, upload: UploadFile
) -> ProjectAssetModel:
    original_name = Path(upload.filename or "asset").name
    extension = Path(original_name).suffix.lower()
    asset_type = _asset_type_for_extension(extension)
    asset_id = uuid.uuid4().hex[:12]
    asset_dir = settings.assets_dir / project_id
    asset_dir.mkdir(parents=True, exist_ok=True)
    destination = asset_dir / f"{asset_id}{extension}"
    # Preserve the original suffix for ffprobe's format detection.  Some image
    # decoders rely on the filename/extension in addition to file contents.
    temporary = asset_dir / f"{asset_id}.uploading{extension}"
    size_bytes = 0
    persisted = False

    try:
        with temporary.open("xb") as output:
            while True:
                chunk = await upload.read(1024 * 1024)
                if not chunk:
                    break
                size_bytes += len(chunk)
                if size_bytes > MAX_ASSET_SIZE_BYTES:
                    raise ValueError("An asset cannot exceed 1 GB.")
                output.write(chunk)
        if size_bytes == 0:
            raise ValueError("The uploaded asset is empty.")

        media = probe_media(temporary)
        if asset_type in ("footage", "image") and (media["width"] <= 0 or media["height"] <= 0):
            raise ValueError("The uploaded file does not contain a readable video or image stream.")
        if asset_type == "audio" and not media["has_audio"]:
            raise ValueError("The uploaded file does not contain a readable audio stream.")
        if asset_type == "footage" and media["duration"] <= 0:
            raise ValueError("Supplementary footage must have a measurable duration.")

        temporary.replace(destination)
        asset = db.create_project_asset(
            {
                "id": asset_id,
                "project_id": project_id,
                "asset_type": asset_type,
                "filename": original_name,
                "description": Path(original_name).stem,
                "mime_type": mimetypes.guess_type(original_name)[0] or "application/octet-stream",
                "size_bytes": size_bytes,
                "duration": media["duration"] if asset_type != "image" else 0.0,
                "width": media["width"],
                "height": media["height"],
                "path": str(destination),
            }
        )
        persisted = True
        return asset
    finally:
        if not persisted:
            temporary.unlink(missing_ok=True)
            destination.unlink(missing_ok=True)
        await upload.close()
