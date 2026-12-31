from __future__ import annotations

import asyncio
import json
import re
from typing import Any

import httpx

from ..config import settings
from ..models import AIEditProposal, ClipModel, ProjectModel, SocialMetadata, TimeSegment, WordToken
from .captions import CAPTION_TEMPLATES, build_initial_edited_words, get_effective_words
from .highlight_detection.base import extract_json_object


FILLER_WORDS = {"um", "uh", "uhm", "umm", "er", "erm", "ah", "hmm", "hm"}

AI_EDIT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "new_title": {"type": ["string", "null"]},
        "new_hook_text": {"type": ["string", "null"]},
        "hook_enabled": {"type": ["boolean", "null"]},
        "new_start_time": {"type": ["number", "null"]},
        "new_end_time": {"type": ["number", "null"]},
        "caption_template_id": {"type": ["string", "null"]},
        "caption_scale": {"type": ["number", "null"]},
        "caption_y_pct": {"type": ["number", "null"]},
        "word_updates": {
            "type": "object",
            "additionalProperties": {"type": "string"},
        },
        "hide_word_ids": {
            "type": "array",
            "items": {"type": "string"},
        },
    },
    "required": ["summary"],
}

SOCIAL_META_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "description": {"type": "string"},
        "hashtags": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "description", "hashtags"],
}


def find_filler_word_ids(clip: ClipModel, transcript_words: list[WordToken]) -> list[str]:
    """Deterministic instant detector for filler words and consecutive word stutters."""
    source = (
        clip.edited_words
        if clip.edited_words is not None
        else build_initial_edited_words(clip, transcript_words)
    )
    flagged: list[str] = []
    prev_clean = ""
    for w in source:
        if w.hidden:
            continue
        clean = re.sub(r"[^\w']", "", w.text.lower()).strip()
        if not clean:
            continue
        if clean in FILLER_WORDS:
            flagged.append(str(w.id))
        elif clean == prev_clean and len(clean) <= 5:
            # Consecutive stutter like "the the" or "I I"
            flagged.append(str(w.id))
        prev_clean = clean
    return flagged


async def _call_llm_json(
    provider: str,
    model: str | None,
    system_prompt: str,
    user_prompt: str,
    flat_schema: dict[str, Any],
) -> dict[str, Any]:
    chosen = (provider or "ollama").lower()
    if chosen == "gemini":
        if not settings.gemini_api_key:
            raise RuntimeError("Gemini API key is not configured.")
        gemini_model = model or settings.gemini_model

        def _call_sync() -> str:
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=settings.gemini_api_key)
            resp = client.models.generate_content(
                model=gemini_model,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    response_mime_type="application/json",
                    temperature=0.25,
                ),
            )
            return resp.text or ""

        raw = await asyncio.to_thread(_call_sync)
        return json.loads(extract_json_object(raw))

    ollama_model = model or settings.ollama_model
    url = f"{settings.ollama_base_url.rstrip('/')}/api/chat"
    async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=10.0)) as client:
        for fmt in (flat_schema, "json"):
            payload = {
                "model": ollama_model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "format": fmt,
                "think": False,
                "stream": False,
                "keep_alive": "0",
                "options": {
                    "temperature": 0.15,
                    "num_ctx": 8192,
                    "num_predict": 1536,
                },
            }
            resp = await client.post(url, json=payload)
            if resp.status_code != 200:
                continue
            content = ((resp.json().get("message") or {}).get("content") or "").strip()
            if not content:
                continue
            try:
                return json.loads(extract_json_object(content))
            except Exception:
                continue
    raise RuntimeError("Ollama did not return valid JSON for AI edit request.")


async def propose_clip_edit(
    project: ProjectModel,
    clip: ClipModel,
    transcript_words: list[WordToken],
    instruction: str,
    provider: str | None = None,
    model: str | None = None,
) -> AIEditProposal:
    src_words = get_effective_words(clip, transcript_words)
    clip_words = [
        w for w in src_words if (w["start"] + w["end"]) / 2.0 >= clip.start_time and (w["start"] + w["end"]) / 2.0 <= clip.end_time
    ]
    word_lines = [f"[{w['id']}] {w['start']:.2f}-{w['end']:.2f}s: {w['text']}" for w in clip_words[:260]]
    template_ids = ", ".join(CAPTION_TEMPLATES.keys())

    # Include small surrounding context so AI can extend IN/OUT safely if asked
    context_before = [
        w["text"] for w in src_words if clip.start_time - 15.0 <= w["start"] < clip.start_time
    ]
    context_after = [
        w["text"] for w in src_words if clip.end_time < w["end"] <= clip.end_time + 15.0
    ]

    system_prompt = (
        "You are an expert short-form video co-editor. Given the current clip settings, "
        "its timestamped caption words (with word IDs), and the creator's editing instruction, "
        "propose ONLY the specific changes needed.\n"
        f"Valid caption_template_id values: {template_ids}.\n"
        "Respond ONLY with valid JSON matching this structure (use null for unchanged fields):\n"
        "{\n"
        '  "summary": "Brief plain-English summary of changes",\n'
        '  "new_title": null,\n'
        '  "new_hook_text": "Optional punchy hook",\n'
        '  "hook_enabled": true,\n'
        '  "new_start_time": null,\n'
        '  "new_end_time": null,\n'
        '  "caption_template_id": null,\n'
        '  "caption_scale": null,\n'
        '  "caption_y_pct": null,\n'
        '  "word_updates": {},\n'
        '  "hide_word_ids": []\n'
        "}\n"
        "Keep new_start_time/new_end_time within the video duration and snapped to real word times. "
        "Only include word IDs that exist in the provided list."
    )

    user_prompt = (
        f"Creator instruction:\n{instruction.strip()}\n\n"
        f"Current clip state:\n"
        f"- title: {clip.title}\n"
        f"- hook_text: {clip.hook_text}\n"
        f"- hook_enabled: {clip.hook_enabled}\n"
        f"- start_time: {clip.start_time:.2f}s, end_time: {clip.end_time:.2f}s "
        f"(duration: {clip.end_time - clip.start_time:.1f}s, video max: {project.duration:.1f}s)\n"
        f"- caption_template_id: {clip.caption_template_id}\n"
        f"- caption_scale: {clip.caption_scale:.2f}\n"
        f"- caption_y_pct: {clip.caption_y_pct:.1f}\n\n"
        f"Context before clip: {' '.join(context_before) or '(none)'}\n"
        f"Context after clip: {' '.join(context_after) or '(none)'}\n\n"
        "Words inside clip:\n" + ("\n".join(word_lines) or "(no spoken words)")
    )

    raw_data = await _call_llm_json(
        provider=provider or project.provider,
        model=model or project.model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        flat_schema=AI_EDIT_SCHEMA,
    )

    valid_ids = {str(w["id"]) for w in clip_words}
    new_start = raw_data.get("new_start_time")
    new_end = raw_data.get("new_end_time")
    if new_start is not None:
        new_start = round(max(0.0, min(float(new_start), max(0.0, project.duration - 0.5))), 2)
    if new_end is not None:
        eff_start = new_start if new_start is not None else clip.start_time
        max_d = project.duration if project.duration > 0 else float(new_end)
        new_end = round(max(eff_start + 0.5, min(float(new_end), max_d)), 2)

    tpl_id = raw_data.get("caption_template_id")
    if tpl_id and tpl_id not in CAPTION_TEMPLATES:
        tpl_id = None

    cap_scale = raw_data.get("caption_scale")
    if cap_scale is not None:
        cap_scale = round(max(0.5, min(1.8, float(cap_scale))), 2)

    cap_y = raw_data.get("caption_y_pct")
    if cap_y is not None:
        cap_y = round(max(10.0, min(92.0, float(cap_y))), 1)

    word_updates_raw = raw_data.get("word_updates") or {}
    word_updates = {
        str(k): str(v).strip()
        for k, v in word_updates_raw.items()
        if str(k) in valid_ids and str(v).strip()
    }
    hide_ids = [
        str(wid) for wid in (raw_data.get("hide_word_ids") or []) if str(wid) in valid_ids
    ]

    new_segments = None
    if new_start is not None or new_end is not None:
        s_val = new_start if new_start is not None else clip.start_time
        e_val = new_end if new_end is not None else clip.end_time
        new_segments = [TimeSegment(start=s_val, end=e_val)]

    return AIEditProposal(
        summary=str(raw_data.get("summary") or "Applied requested edit."),
        new_title=raw_data.get("new_title") or None,
        new_hook_text=raw_data.get("new_hook_text") if raw_data.get("new_hook_text") is not None else None,
        hook_enabled=raw_data.get("hook_enabled"),
        new_start_time=new_start,
        new_end_time=new_end,
        new_segments=new_segments,
        caption_template_id=tpl_id,
        caption_scale=cap_scale,
        caption_y_pct=cap_y,
        word_updates=word_updates,
        hide_word_ids=hide_ids,
    )


async def generate_social_metadata(
    project: ProjectModel,
    clip: ClipModel,
    transcript_words: list[WordToken],
    provider: str | None = None,
    model: str | None = None,
) -> SocialMetadata:
    src_words = get_effective_words(clip, transcript_words)
    clip_text = " ".join(
        w["text"] for w in src_words if clip.start_time <= (w["start"] + w["end"]) / 2.0 <= clip.end_time
    )

    system_prompt = (
        "You are a viral social media strategist for YouTube Shorts, Instagram Reels, and TikTok.\n"
        "Respond ONLY with valid JSON:\n"
        '{"title": "Punchy clickable title (max 70 chars)", "description": "Short engaging 1-2 sentence caption", "hashtags": ["#tag1", "#tag2"]}'
    )
    user_prompt = (
        f"Clip title: {clip.title}\n"
        f"Hook text: {clip.hook_text}\n"
        f"Clip transcript:\n{clip_text[:2500] or '(no transcript)'}\n\n"
        "Write an irresistible title, concise description, and 5-8 relevant hashtags."
    )
    data = await _call_llm_json(
        provider=provider or project.provider,
        model=model or project.model,
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        flat_schema=SOCIAL_META_SCHEMA,
    )
    tags = [
        t if str(t).startswith("#") else f"#{str(t).lstrip('#')}"
        for t in (data.get("hashtags") or [])
        if str(t).strip()
    ]
    return SocialMetadata(
        title=str(data.get("title") or clip.title).strip()[:100],
        description=str(data.get("description") or "").strip()[:500],
        hashtags=tags[:10],
    )
