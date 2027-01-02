from __future__ import annotations

from typing import Literal

import httpx

from ...models import TranscriptSegment, WordToken
from .base import (
    ClipSuggestion,
    HighlightDetector,
    build_system_instruction,
    build_user_message,
    chunk_segments,
    format_transcript_for_llm,
    parse_highlight_response,
    snap_and_validate_clips,
)


# Flat inline JSON schema (no $defs/$ref) for reliable grammar support on Ollama
OLLAMA_HIGHLIGHT_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "clips": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "start": {"type": "number"},
                    "end": {"type": "number"},
                    "title": {"type": "string"},
                    "hook_text": {"type": "string"},
                    "reason": {"type": "string"},
                    "score": {"type": "integer"},
                },
                "required": ["start", "end", "title", "hook_text", "reason", "score"],
            },
        }
    },
    "required": ["clips"],
}


def ollama_model_supports_vision(show_payload: dict) -> bool:
    capabilities = show_payload.get("capabilities")
    if isinstance(capabilities, list):
        if any(str(value).lower() == "vision" for value in capabilities):
            return True
    details = show_payload.get("details")
    if isinstance(details, dict):
        families = details.get("families") or []
        if isinstance(families, list):
            if any("vision" in str(value).lower() for value in families):
                return True
    return False


class OllamaDetector(HighlightDetector):
    name = "ollama"

    def __init__(self, base_url: str = "http://localhost:11434", model: str = "qwen3.5:4b") -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model

    async def supports_images(self) -> bool:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=3.0)) as client:
            try:
                response = await client.post(
                    f"{self.base_url}/api/show",
                    json={"model": self.model},
                )
            except httpx.HTTPError as exc:
                raise RuntimeError(
                    f"Could not verify Ollama vision support for {self.model}: {exc}"
                ) from exc
        if response.status_code != 200:
            raise RuntimeError(
                f"Ollama returned HTTP {response.status_code} while checking model capabilities."
            )
        return ollama_model_supports_vision(response.json())

    async def _call_chat(
        self,
        client: httpx.AsyncClient,
        system_prompt: str,
        user_prompt: str,
        format_value: dict | str,
        think_setting: bool | None = False,
    ) -> str:
        payload: dict = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "format": format_value,
            "stream": False,
            "keep_alive": "0",
            "options": {
                "temperature": 0,
                "num_ctx": 8192,
                "num_predict": 2048,
            },
        }
        if think_setting is not None:
            payload["think"] = think_setting

        resp = await client.post(f"{self.base_url}/api/chat", json=payload)
        if resp.status_code != 200:
            raise RuntimeError(f"Ollama returned HTTP {resp.status_code}: {resp.text[:300]}")
        body = resp.json()
        message = body.get("message") or {}
        content = (message.get("content") or "").strip()
        if not content:
            raise RuntimeError(
                f"Ollama returned empty content (done_reason={body.get('done_reason')!r})."
            )
        return content

    async def _analyze_chunk(
        self,
        client: httpx.AsyncClient,
        system_prompt: str,
        user_message: str,
    ) -> list[ClipSuggestion]:
        # On Qwen 3.5 + Ollama 0.30.x, think=False + flat inline schema (or "json")
        # avoids the thinking-loop / empty-content bug caused by nested $defs schemas.
        attempts: list[tuple[dict | str, bool | None]] = [
            (OLLAMA_HIGHLIGHT_SCHEMA, False),
            ("json", False),
            ("json", None),
        ]
        last_error: Exception | None = None
        last_raw = ""

        for fmt, think_setting in attempts:
            try:
                raw = await self._call_chat(client, system_prompt, user_message, fmt, think_setting)
                last_raw = raw
                parsed = parse_highlight_response(raw)
                if parsed.clips:
                    return parsed.clips
            except Exception as exc:
                last_error = exc
                continue

        if last_error:
            snippet = last_raw[:240].replace("\n", " ")
            extra = f" | raw preview: {snippet}" if snippet else ""
            raise RuntimeError(f"Ollama failed to return valid highlight JSON: {last_error}{extra}")
        return []

    async def analyze(
        self,
        transcript_segments: list[TranscriptSegment],
        words: list[WordToken],
        video_duration: float,
        user_prompt: str,
        mode: Literal["multi", "single"] = "multi",
        min_duration: float = 25.0,
        max_duration: float = 60.0,
        max_clips: int = 5,
        overlap_threshold: float = 0.75,
    ) -> list[ClipSuggestion]:
        if not transcript_segments:
            return []

        chunks = chunk_segments(transcript_segments, chunk_seconds=480.0, overlap_seconds=60.0)
        system_prompt = build_system_instruction(mode, min_duration, max_duration, max_clips)
        all_candidates: list[ClipSuggestion] = []

        per_chunk_limit = max_clips if len(chunks) == 1 else max(2, max_clips)
        async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0)) as client:
            for chunk in chunks:
                chunk_text = format_transcript_for_llm(chunk)
                user_msg = build_user_message(
                    chunk_text=chunk_text,
                    user_prompt=user_prompt,
                    video_duration=video_duration,
                    chunk_start=chunk[0].start,
                    chunk_end=chunk[-1].end,
                    mode=mode,
                    min_duration=min_duration,
                    max_duration=max_duration,
                    max_clips=per_chunk_limit,
                )
                found = await self._analyze_chunk(client, system_prompt, user_msg)
                all_candidates.extend(found)

        return snap_and_validate_clips(
            suggestions=all_candidates,
            segments=transcript_segments,
            words=words,
            video_duration=video_duration,
            min_duration=min_duration,
            max_duration=max_duration,
            max_clips=max_clips,
            mode=mode,
            overlap_threshold=overlap_threshold,
        )
