from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from typing import Literal

from pydantic import BaseModel, Field

from ...models import TranscriptSegment, WordToken


class ClipSuggestion(BaseModel):
    start: float = Field(ge=0, description="Start time in seconds in the original video.")
    end: float = Field(gt=0, description="End time in seconds in the original video.")
    title: str = Field(description="Short punchy clip title (3-7 words).")
    hook_text: str = Field(
        default="",
        description="Optional short attention-grabbing opening hook overlay text (max 8 words).",
    )
    reason: str = Field(description="Brief reason why this moment works as a standalone short.")
    score: int = Field(
        default=80,
        ge=0,
        le=100,
        description="Engagement heuristic score 0-100 (hook 25, emotion 20, value 20, standalone 20, ending 15).",
    )


class HighlightResponse(BaseModel):
    clips: list[ClipSuggestion] = Field(default_factory=list)


class HighlightDetector(ABC):
    name: str

    async def supports_images(self) -> bool:
        return False

    @abstractmethod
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
        ...


def format_timestamp(seconds: float) -> str:
    seconds = max(0.0, seconds)
    mins = int(seconds // 60)
    secs = seconds - mins * 60
    return f"{mins:02d}:{secs:04.1f}"


def format_transcript_for_llm(segments: list[TranscriptSegment]) -> str:
    lines: list[str] = []
    for seg in segments:
        lines.append(f"[{seg.start:.1f}s - {seg.end:.1f}s] {seg.text}")
    return "\n".join(lines)


def chunk_segments(
    segments: list[TranscriptSegment],
    chunk_seconds: float = 600.0,
    overlap_seconds: float = 60.0,
) -> list[list[TranscriptSegment]]:
    if not segments:
        return []
    total_end = segments[-1].end
    if total_end <= chunk_seconds * 1.15:
        return [segments]

    chunks: list[list[TranscriptSegment]] = []
    window_start = 0.0
    step = max(60.0, chunk_seconds - overlap_seconds)

    while window_start < total_end:
        window_end = window_start + chunk_seconds
        group = [s for s in segments if s.end >= window_start and s.start <= window_end]
        if group:
            chunks.append(group)
        if window_end >= total_end:
            break
        window_start += step
    return chunks


def build_system_instruction(
    mode: Literal["multi", "single"],
    min_duration: float,
    max_duration: float,
    max_clips: int,
) -> str:
    target_desc = (
        "exactly 1 best standalone short clip"
        if mode == "single"
        else f"a target of {max_clips} distinct standalone short clips"
    )
    return (
        "You are an expert short-form video editor selecting viral, self-contained moments for "
        "YouTube Shorts, Instagram Reels, and TikTok.\n"
        f"Select {target_desc}.\n"
        f"Each clip MUST be between {min_duration:.0f} and {max_duration:.0f} seconds long "
        "(unless the source video itself is shorter, in which case choose the strongest full moment).\n"
        "Every clip must:\n"
        "- Start cleanly at the beginning of a sentence/thought with a strong hook.\n"
        "- Make complete sense without watching the rest of the video.\n"
        "- End cleanly on a complete, satisfying thought.\n"
        "- Use exact numeric seconds from the transcript timestamps (start, end).\n"
        "- Partial time overlap is allowed when clips focus on meaningfully different content; do not return near-duplicate moments.\n"
        "Return fewer clips only when the transcript does not contain enough distinct moments that meet the duration and quality constraints.\n"
        "Score each clip 0-100 using: Hook (25%), Emotional engagement (20%), "
        "Information value (20%), Standalone context (20%), Strong ending (15%).\n"
        "Include concise hook_text (3-8 words) suitable as an opening caption overlay.\n"
        "Respond ONLY with valid JSON matching this exact structure (numbers for start, end, score):\n"
        '{\n'
        '  "clips": [\n'
        '    {\n'
        '      "start": 12.5,\n'
        '      "end": 48.0,\n'
        '      "title": "Short Punchy Title",\n'
        '      "hook_text": "Wait until you hear this",\n'
        '      "reason": "Strong opening hook and complete story.",\n'
        '      "score": 88\n'
        '    }\n'
        '  ]\n'
        '}'
    )


def build_user_message(
    chunk_text: str,
    user_prompt: str,
    video_duration: float,
    chunk_start: float,
    chunk_end: float,
    mode: Literal["multi", "single"],
    min_duration: float,
    max_duration: float,
    max_clips: int,
) -> str:
    clip_count_text = "1 clip" if mode == "single" else f"{max_clips} clips (requested target)"
    return (
        f"Creator instructions:\n{user_prompt.strip()}\n\n"
        f"Video total duration: {video_duration:.1f}s\n"
        f"Transcript window: {chunk_start:.1f}s to {chunk_end:.1f}s\n"
        f"Requested target: {clip_count_text}, each {min_duration:.0f}-{max_duration:.0f}s.\n\n"
        f"Timestamped transcript:\n{chunk_text}\n\n"
        "Return JSON with a top-level `clips` array."
    )


def extract_json_object(raw_text: str) -> str:
    cleaned = raw_text.strip()
    # Strip <think>...</think> blocks emitted by reasoning models
    cleaned = re.sub(r"<think>.*?</think>", "", cleaned, flags=re.DOTALL | re.IGNORECASE).strip()
    # Strip markdown ```json ... ``` fences
    fence_match = re.search(r"```(?:json)?\s*(.*?)```", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    if cleaned.startswith("{") and cleaned.endswith("}"):
        return cleaned

    start_idx = cleaned.find("{")
    end_idx = cleaned.rfind("}")
    if start_idx != -1 and end_idx > start_idx:
        return cleaned[start_idx : end_idx + 1]
    return cleaned


def parse_highlight_response(raw_text: str) -> HighlightResponse:
    json_str = extract_json_object(raw_text)
    data = json.loads(json_str)
    if isinstance(data, list):
        data = {"clips": data}
    return HighlightResponse.model_validate(data)


def snap_and_validate_clips(
    suggestions: list[ClipSuggestion],
    segments: list[TranscriptSegment],
    words: list[WordToken],
    video_duration: float,
    min_duration: float,
    max_duration: float,
    max_clips: int,
    mode: Literal["multi", "single"],
    overlap_threshold: float = 0.75,
    content_similarity_threshold: float = 0.8,
) -> list[ClipSuggestion]:
    if not suggestions:
        return []

    eff_min = min(min_duration, max(3.0, video_duration * 0.5))
    snapped: list[ClipSuggestion] = []

    for clip in suggestions:
        start = max(0.0, min(clip.start, max(0.0, video_duration - 1.0)))
        end = max(start + 1.0, min(clip.end, video_duration))

        # Snap to nearest word boundaries so cuts never slice mid-word
        if words:
            nearest_start = min(words, key=lambda w: abs(w.start - start))
            if abs(nearest_start.start - start) <= 2.5:
                start = max(0.0, nearest_start.start - 0.1)

            nearest_end = min(words, key=lambda w: abs(w.end - end))
            if abs(nearest_end.end - end) <= 2.5:
                end = min(video_duration, nearest_end.end + 0.18)
        elif segments:
            nearest_seg_s = min(segments, key=lambda s: abs(s.start - start))
            if abs(nearest_seg_s.start - start) <= 3.0:
                start = nearest_seg_s.start
            nearest_seg_e = min(segments, key=lambda s: abs(s.end - end))
            if abs(nearest_seg_e.end - end) <= 3.0:
                end = nearest_seg_e.end

        if end - start < 2.0:
            continue

        # Clamp overly long clips gently
        if end - start > max_duration + 15.0:
            end = min(video_duration, start + max_duration)

        # Pad slightly if just below eff_min and room exists
        if end - start < eff_min and video_duration >= eff_min:
            needed = eff_min - (end - start)
            end = min(video_duration, end + needed)
            if end - start < eff_min:
                start = max(0.0, end - eff_min)

        snapped.append(
            ClipSuggestion(
                start=round(start, 2),
                end=round(end, 2),
                title=(clip.title or "Untitled Clip").strip()[:80],
                hook_text=(clip.hook_text or "").strip()[:100],
                reason=(clip.reason or "Engaging moment selected by AI").strip()[:300],
                score=max(0, min(100, int(clip.score))),
            )
        )

    def content_tokens(clip: ClipSuggestion) -> set[str]:
        text = " ".join(
            segment.text
            for segment in segments
            if segment.start < clip.end and segment.end > clip.start
        )
        return set(re.findall(r"\w+", text.casefold()))

    # Keep partial overlaps when the transcript shows that their content differs.
    snapped.sort(key=lambda c: c.score, reverse=True)
    deduped: list[ClipSuggestion] = []
    for cand in snapped:
        duplicate = False
        cand_dur = max(0.1, cand.end - cand.start)
        cand_tokens = content_tokens(cand)
        for kept in deduped:
            overlap = min(cand.end, kept.end) - max(cand.start, kept.start)
            if overlap <= 0:
                continue
            overlap_ratio = overlap / min(cand_dur, max(0.1, kept.end - kept.start))
            kept_tokens = content_tokens(kept)
            union = cand_tokens | kept_tokens
            similarity = len(cand_tokens & kept_tokens) / len(union) if union else 0.0
            if overlap_ratio >= overlap_threshold and similarity >= content_similarity_threshold:
                duplicate = True
                break
        if not duplicate:
            deduped.append(cand)

    limit = 1 if mode == "single" else max(1, max_clips)
    selected = deduped[:limit]
    # Order chronologically for layer clarity in the timeline
    selected.sort(key=lambda c: c.start)
    return selected
