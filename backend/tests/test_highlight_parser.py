from app.models import TranscriptSegment, WordToken
from app.services.highlight_detection.base import (
    ClipSuggestion,
    extract_json_object,
    parse_highlight_response,
    snap_and_validate_clips,
)
from app.services.highlight_detection.ollama_provider import ollama_model_supports_vision


def test_ollama_vision_capability_requires_explicit_capability():
    assert ollama_model_supports_vision({"capabilities": ["completion", "vision"]}) is True
    assert ollama_model_supports_vision({"capabilities": ["completion"]}) is False
    assert ollama_model_supports_vision({"details": {"families": ["qwen2"]}}) is False


def test_extract_json_strips_think_and_fences():
    raw = """<think>
Let me pick the best moment...
</think>
```json
{
  "clips": [
    {"start": 10.0, "end": 42.0, "title": "Big Reveal", "hook_text": "Watch this", "reason": "Strong hook", "score": 91}
  ]
}
```"""
    parsed = parse_highlight_response(raw)
    assert len(parsed.clips) == 1
    assert parsed.clips[0].title == "Big Reveal"
    assert parsed.clips[0].score == 91


def test_extract_json_from_noisy_text():
    raw = 'Here is my analysis: {"clips": [{"start": 5, "end": 35, "title": "Tip", "reason": "Useful", "score": 82}]} Hope that helps!'
    assert extract_json_object(raw).startswith("{")
    parsed = parse_highlight_response(raw)
    assert parsed.clips[0].start == 5


def test_snap_and_deduplicate_clips():
    words = [
        WordToken(id=0, start=9.8, end=10.3, text="Start"),
        WordToken(id=1, start=39.2, end=39.9, text="End"),
        WordToken(id=2, start=60.5, end=61.0, text="Second"),
        WordToken(id=3, start=89.0, end=89.7, text="Finish"),
    ]
    segs = [
        TranscriptSegment(id=0, start=9.8, end=39.9, text="Start ... End"),
        TranscriptSegment(id=1, start=60.5, end=89.7, text="Second ... Finish"),
    ]
    suggestions = [
        ClipSuggestion(start=10.2, end=39.5, title="Winner", reason="Great", score=92),
        ClipSuggestion(start=12.0, end=38.0, title="Duplicate Overlap", reason="Weaker", score=70),
        ClipSuggestion(start=61.0, end=89.5, title="Clip Two", reason="Solid", score=86),
    ]
    result = snap_and_validate_clips(
        suggestions=suggestions,
        segments=segs,
        words=words,
        video_duration=120.0,
        min_duration=20.0,
        max_duration=60.0,
        max_clips=5,
        mode="multi",
    )
    assert len(result) == 2
    assert [c.title for c in result] == ["Winner", "Clip Two"]
    # Snapped to word boundary minus tiny pre-roll
    assert result[0].start < 10.0
    assert result[0].end > 39.9


def test_partial_overlap_keeps_distinct_transcript_content_and_threshold_is_configurable():
    segments = [
        TranscriptSegment(id=0, start=10, end=20, text="alpha opening idea"),
        TranscriptSegment(id=1, start=20, end=30, text="shared middle context"),
        TranscriptSegment(id=2, start=30, end=40, text="shared middle conclusion"),
        TranscriptSegment(id=3, start=40, end=50, text="gamma closing thought"),
    ]
    suggestions = [
        ClipSuggestion(start=10, end=40, title="First focus", reason="First", score=95),
        ClipSuggestion(start=20, end=50, title="Different focus", reason="Second", score=90),
    ]

    distinct = snap_and_validate_clips(
        suggestions=suggestions,
        segments=segments,
        words=[],
        video_duration=60,
        min_duration=20,
        max_duration=40,
        max_clips=5,
        mode="multi",
        overlap_threshold=0.65,
    )
    assert [clip.title for clip in distinct] == ["First focus", "Different focus"]

    similar_segments = [
        TranscriptSegment(id=0, start=10, end=50, text="the same repeated advice applies to every case")
    ]
    near_duplicates = snap_and_validate_clips(
        suggestions=[
            ClipSuggestion(start=10, end=40, title="Original", reason="First", score=95),
            ClipSuggestion(start=11, end=39, title="Near duplicate", reason="Second", score=90),
        ],
        segments=similar_segments,
        words=[],
        video_duration=60,
        min_duration=20,
        max_duration=40,
        max_clips=5,
        mode="multi",
        overlap_threshold=0.65,
    )
    assert [clip.title for clip in near_duplicates] == ["Original"]
