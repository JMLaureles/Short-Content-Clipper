from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter

from ..config import resolve_ffmpeg, resolve_ffprobe, settings, update_env_value
from ..models import SettingsStatusResponse, SettingsUpdateRequest
from ..services.captions import CAPTION_TEMPLATES
from ..services.highlight_detection.factory import list_ollama_models
from ..services.transcription import detect_cuda_devices


router = APIRouter(prefix="/api", tags=["settings"])


@router.get("/settings/status", response_model=SettingsStatusResponse)
async def get_settings_status() -> SettingsStatusResponse:
    ffmpeg = resolve_ffmpeg()
    ffprobe = resolve_ffprobe()
    ollama_ok, ollama_models = await list_ollama_models()
    cuda_count = detect_cuda_devices()
    return SettingsStatusResponse(
        ffmpeg_available=ffmpeg is not None,
        ffmpeg_path=ffmpeg,
        ffprobe_available=ffprobe is not None,
        ollama_available=ollama_ok,
        ollama_base_url=settings.ollama_base_url,
        ollama_model=settings.ollama_model,
        ollama_models=ollama_models,
        gemini_configured=bool(settings.gemini_api_key.strip()),
        gemini_model=settings.gemini_model,
        whisper_model=settings.whisper_model,
        cuda_available=cuda_count > 0,
        cuda_device_count=cuda_count,
    )


@router.put("/settings", response_model=SettingsStatusResponse)
async def update_settings(payload: SettingsUpdateRequest) -> SettingsStatusResponse:
    if payload.ollama_base_url is not None:
        settings.ollama_base_url = payload.ollama_base_url.strip()
        update_env_value("OLLAMA_BASE_URL", settings.ollama_base_url)
    if payload.ollama_model is not None:
        settings.ollama_model = payload.ollama_model.strip()
        update_env_value("OLLAMA_MODEL", settings.ollama_model)
    if payload.gemini_api_key is not None:
        settings.gemini_api_key = payload.gemini_api_key.strip()
        update_env_value("GEMINI_API_KEY", settings.gemini_api_key)
    if payload.gemini_model is not None:
        settings.gemini_model = payload.gemini_model.strip()
        update_env_value("GEMINI_MODEL", settings.gemini_model)
    if payload.whisper_model is not None:
        settings.whisper_model = payload.whisper_model.strip()
        update_env_value("WHISPER_MODEL", settings.whisper_model)
    return await get_settings_status()


@router.get("/templates")
async def get_caption_templates() -> list[dict]:
    return [asdict(t) for t in CAPTION_TEMPLATES.values()]
