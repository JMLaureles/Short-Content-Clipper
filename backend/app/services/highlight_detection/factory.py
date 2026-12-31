from __future__ import annotations

import httpx

from ...config import settings
from .base import HighlightDetector
from .gemini_provider import GeminiDetector
from .ollama_provider import OllamaDetector


def create_detector(provider: str, model: str | None = None) -> HighlightDetector:
    name = (provider or "ollama").lower()
    if name == "gemini":
        return GeminiDetector(
            api_key=settings.gemini_api_key,
            model=model or settings.gemini_model,
        )
    if name == "ollama":
        return OllamaDetector(
            base_url=settings.ollama_base_url,
            model=model or settings.ollama_model,
        )
    raise ValueError(f"Unsupported AI provider: {provider}")


async def list_ollama_models() -> tuple[bool, list[str]]:
    url = f"{settings.ollama_base_url.rstrip('/')}/api/tags"
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return False, []
            data = resp.json()
            names = [m["name"] for m in data.get("models", []) if "name" in m]
            return True, names
    except Exception:
        return False, []
