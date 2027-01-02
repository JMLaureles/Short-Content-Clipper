from __future__ import annotations

import os
import shutil
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT_DIR / "backend"
STORAGE_DIR = Path(os.environ.get("CONTENT_CLIPPER_STORAGE_DIR", str(ROOT_DIR / "storage")))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen3.5:4b"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    whisper_model: str = "small"
    whisper_device: str = "auto"
    whisper_compute_type: str = "auto"

    ffmpeg_path: str = ""
    ffprobe_path: str = ""

    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    @property
    def uploads_dir(self) -> Path:
        return STORAGE_DIR / "uploads"

    @property
    def assets_dir(self) -> Path:
        return STORAGE_DIR / "assets"

    @property
    def audio_dir(self) -> Path:
        return STORAGE_DIR / "audio"

    @property
    def transcripts_dir(self) -> Path:
        return STORAGE_DIR / "transcripts"

    @property
    def subtitles_dir(self) -> Path:
        return STORAGE_DIR / "subtitles"

    @property
    def exports_dir(self) -> Path:
        return STORAGE_DIR / "exports"

    @property
    def db_path(self) -> Path:
        return STORAGE_DIR / "content_clipper.db"

    def ensure_dirs(self) -> None:
        for d in (
            STORAGE_DIR,
            self.uploads_dir,
            self.assets_dir,
            self.audio_dir,
            self.transcripts_dir,
            self.subtitles_dir,
            self.exports_dir,
        ):
            d.mkdir(parents=True, exist_ok=True)


def _find_binary(name: str, configured: str) -> str | None:
    if configured and Path(configured).is_file():
        return configured
    found = shutil.which(name)
    if found:
        return found

    # Check common Windows install locations (including winget packages before shell restart)
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    candidates: list[Path] = [
        Path(f"C:/ffmpeg/bin/{name}.exe"),
        Path(f"C:/Program Files/ffmpeg/bin/{name}.exe"),
    ]
    if local_app_data:
        winget_dir = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        if winget_dir.is_dir():
            for match in winget_dir.glob(f"**/{name}.exe"):
                candidates.append(match)
        links_candidate = Path(local_app_data) / "Microsoft" / "WinGet" / "Links" / f"{name}.exe"
        candidates.append(links_candidate)

    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return None


settings = Settings()
settings.ensure_dirs()


def resolve_ffmpeg() -> str | None:
    return _find_binary("ffmpeg", settings.ffmpeg_path)


def resolve_ffprobe() -> str | None:
    return _find_binary("ffprobe", settings.ffprobe_path)


def update_env_value(key: str, value: str) -> None:
    env_path = BACKEND_DIR / ".env"
    lines: list[str] = []
    if env_path.is_file():
        lines = env_path.read_text(encoding="utf-8").splitlines()
    updated = False
    new_lines: list[str] = []
    for line in lines:
        if line.strip().startswith(f"{key}="):
            new_lines.append(f"{key}={value}")
            updated = True
        else:
            new_lines.append(line)
    if not updated:
        new_lines.append(f"{key}={value}")
    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
