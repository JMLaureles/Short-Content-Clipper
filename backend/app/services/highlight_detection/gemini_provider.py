from __future__ import annotations

import asyncio
from typing import Literal

from ...models import TranscriptSegment, WordToken
from .base import (
    ClipSuggestion,
    HighlightDetector,
    HighlightResponse,
    build_system_instruction,
    build_user_message,
    chunk_segments,
    format_transcript_for_llm,
    parse_highlight_response,
    snap_and_validate_clips,
)


def _metadata_supports_images(metadata: object, configured_model: str) -> bool:
    """Gemini Model metadata has supported_actions, not a modality/capabilities field."""
    if isinstance(metadata, dict):
        resource_name = metadata.get("name")
        actions = metadata.get("supported_actions")
    else:
        resource_name = getattr(metadata, "name", None)
        actions = getattr(metadata, "supported_actions", None)

    model_name = str(resource_name or configured_model).rsplit("/", 1)[-1].lower()
    is_gemini_model = model_name.startswith("gemini-") and not any(
        marker in model_name for marker in ("embedding", "aqa")
    )
    supported_actions = {str(action).lower() for action in (actions or [])}
    return (
        is_gemini_model
        and "generatecontent" in supported_actions
    )


class GeminiDetector(HighlightDetector):
    name = "gemini"

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        if not api_key:
            raise RuntimeError(
                "Gemini API key is not configured. Add GEMINI_API_KEY in Settings or backend/.env."
            )
        self.api_key = api_key
        self.model = model

    async def supports_images(self) -> bool:
        try:
            from google import genai

            client = genai.Client(api_key=self.api_key)
            metadata = await asyncio.to_thread(
                client.models.get,
                model=self.model,
            )
        except Exception as exc:
            raise RuntimeError(
                f"Could not verify Gemini image support for {self.model}: {exc}"
            ) from exc
        return _metadata_supports_images(metadata, self.model)

    def _call_sync(self, system_prompt: str, user_message: str) -> HighlightResponse:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=self.api_key)
        response = client.models.generate_content(
            model=self.model,
            contents=user_message,
            config=types.GenerateContentConfig(
                system_instruction=system_prompt,
                response_mime_type="application/json",
                response_schema=HighlightResponse,
                temperature=0.2,
            ),
        )
        if getattr(response, "parsed", None) is not None and isinstance(response.parsed, HighlightResponse):
            return response.parsed
        return parse_highlight_response(response.text or "")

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

        # Gemini Flash handles large context windows cleanly, so use wide chunks
        chunks = chunk_segments(transcript_segments, chunk_seconds=3600.0, overlap_seconds=120.0)
        system_prompt = build_system_instruction(mode, min_duration, max_duration, max_clips)
        all_candidates: list[ClipSuggestion] = []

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
                max_clips=max_clips,
            )
            parsed = await asyncio.to_thread(self._call_sync, system_prompt, user_msg)
            all_candidates.extend(parsed.clips)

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
