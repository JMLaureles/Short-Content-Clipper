from pathlib import Path

from app.models import CaptionOverride, ClipModel, TimeSegment, WordToken
from app.services.captions import (
    collect_remapped_words,
    compute_effective_segments,
    escape_ffmpeg_filter_path,
    format_ass_time,
    generate_ass_subtitles,
    hex_to_ass_color,
)


def _sample_clip(**kwargs) -> ClipModel:
    defaults = dict(
        id="clip1",
        project_id="proj1",
        layer_index=0,
        title="Test Clip",
        hook_text="Wait for this moment",
        start_time=10.0,
        end_time=20.0,
        segments=[TimeSegment(start=10.0, end=20.0)],
        caption_template_id="hormozi_pop",
    )
    defaults.update(kwargs)
    return ClipModel(**defaults)


def test_hex_to_ass_color():
    assert hex_to_ass_color("#FFE600", 0) == "&H0000E6FF"
    assert hex_to_ass_color("#FFFFFF", 128) == "&H80FFFFFF"


def test_format_ass_time():
    assert format_ass_time(0) == "0:00:00.00"
    assert format_ass_time(65.43) == "0:01:05.43"
    assert format_ass_time(3661.999) == "1:01:02.00"


def test_escape_ffmpeg_filter_path():
    p = Path("C:/Users/Asus/storage/subtitles/clip1.ass")
    escaped = escape_ffmpeg_filter_path(p)
    assert r"\:" in escaped or ":" not in escaped.replace(r"\:", "")
    assert "\\" not in escaped.replace(r"\:", "").replace(r"\'", "").replace(r"\[", "").replace(r"\]", "")


def test_auto_trim_pauses_splits_segments():
    clip = _sample_clip(auto_trim_pauses=True, pause_threshold=0.7)
    words = [
        WordToken(id=0, start=10.2, end=10.6, text="Hello"),
        WordToken(id=1, start=10.7, end=11.0, text="world"),
        # 2.5s silence gap
        WordToken(id=2, start=13.5, end=14.0, text="Back"),
        WordToken(id=3, start=14.1, end=14.6, text="again"),
    ]
    segs = compute_effective_segments(clip, words)
    assert len(segs) == 2
    assert segs[0].end < segs[1].start


def test_caption_cues_map_source_time_across_multi_segment_output():
    clip = _sample_clip(
        start_time=10.0,
        end_time=21.0,
        segments=[TimeSegment(start=10.0, end=12.0), TimeSegment(start=20.0, end=21.0)],
    )
    cues = [
        WordToken(id=0, start=10.5, end=11.0, text="First"),
        WordToken(id=1, start=20.25, end=20.75, text="Second"),
    ]

    remapped = collect_remapped_words(clip, cues, clip.segments)

    assert [(item["start"], item["end"]) for item in remapped] == [
        (0.5, 1.0),
        (2.25, 2.75),
    ]


def test_generate_ass_with_word_overrides(tmp_path: Path):
    clip = _sample_clip(
        caption_overrides=CaptionOverride(
            word_texts={"1": "FIXED"},
            hidden_word_ids=[2],
        )
    )
    words = [
        WordToken(id=0, start=10.1, end=10.5, text="This"),
        WordToken(id=1, start=10.6, end=11.0, text="wrong"),
        WordToken(id=2, start=11.1, end=11.4, text="uhh"),
        WordToken(id=3, start=11.5, end=12.0, text="works"),
    ]
    out = tmp_path / "test.ass"
    generate_ass_subtitles(clip, words, out)
    content = out.read_text(encoding="utf-8")
    assert "Wait for this moment" in content
    assert "FIXED" in content
    assert "WRONG" not in content
    assert "UHH" not in content
    assert "WORKS" in content


def test_disabling_speech_captions_keeps_hook_overlay(tmp_path: Path):
    clip = _sample_clip(hook_text="Keep this hook")
    words = [WordToken(id=0, start=10.1, end=10.6, text="Spoken words")]
    out = tmp_path / "captions_off.ass"

    generate_ass_subtitles(clip, words, out, include_speech_captions=False)

    content = out.read_text(encoding="utf-8")
    assert "Keep this hook" in content
    assert "SPOKEN" not in content


def test_hook_start_zero_is_not_treated_as_unset_for_later_clip(tmp_path: Path):
    clip = _sample_clip(
        start_time=10.0,
        end_time=20.0,
        hook_text="At source zero",
        hook_start_time=0.0,
        hook_end_time=3.0,
    )
    out = tmp_path / "zero_start_hook.ass"
    generate_ass_subtitles(
        clip,
        [],
        out,
        effective_segments=[TimeSegment(start=10.0, end=20.0)],
        output_width=540,
        output_height=960,
    )
    content = out.read_text(encoding="utf-8")
    assert ",Hook," not in content


def test_transformed_hook_is_exported_at_canvas_position_and_rotation(tmp_path: Path):
    clip = _sample_clip(
        hook_text="Move me",
        hook_start_time=11.0,
        hook_end_time=15.0,
        hook_canvas_x=0.0,
        hook_canvas_y=0.25,
        hook_canvas_width=0.45,
        hook_canvas_height=0.14,
        hook_rotation=-12.5,
    )
    out = tmp_path / "transformed_hook.ass"
    generate_ass_subtitles(
        clip,
        [],
        out,
        effective_segments=[TimeSegment(start=10.0, end=20.0)],
        output_width=540,
        output_height=960,
    )
    content = out.read_text(encoding="utf-8")
    assert "Move me" in content
    assert "\\pos(121.5,307.2)" in content
    assert "\\frz(-12.5)" in content


def test_ass_output_resolution_and_style_scale_with_custom_canvas(tmp_path: Path):
    out = tmp_path / "custom_resolution.ass"
    generate_ass_subtitles(
        _sample_clip(),
        [],
        out,
        output_width=1920,
        output_height=1080,
    )
    content = out.read_text(encoding="utf-8")
    assert "PlayResX: 1920" in content
    assert "PlayResY: 1080" in content
    assert "Style: Caption,Arial Black,47," in content


def test_ass_caption_events_never_overlap_and_avoid_width_pop(tmp_path: Path):
    import re

    def to_cs(ts: str) -> int:
        h, m, s = ts.split(":")
        sec, cs = s.split(".")
        return (int(h) * 3600 + int(m) * 60 + int(sec)) * 100 + int(cs)

    clip = _sample_clip(caption_template_id="hormozi_pop")
    # Overlapping Whisper word timestamps across two groups
    words = [
        WordToken(id=0, start=10.00, end=10.60, text="Everything"),
        WordToken(id=1, start=10.50, end=11.10, text="changes"),
        WordToken(id=2, start=11.00, end=11.60, text="immediately"),
        # Tight transition to next group (previous word end overlaps next word start)
        WordToken(id=3, start=11.55, end=12.00, text="when"),
        WordToken(id=4, start=11.98, end=12.40, text="you"),
        WordToken(id=5, start=12.35, end=12.80, text="ship"),
    ]
    out = tmp_path / "no_overlap.ass"
    generate_ass_subtitles(clip, words, out)
    content = out.read_text(encoding="utf-8")

    # No auto-wrap flicker and no horizontal scale pop on multi-word templates
    assert "WrapStyle: 2" in content
    assert r"\fscx" not in content

    caption_lines = [ln for ln in content.splitlines() if ln.startswith("Dialogue: 1,")]
    assert len(caption_lines) == 6
    spans = []
    for ln in caption_lines:
        m = re.match(r"Dialogue: 1,(\d+:\d+:\d+\.\d+),(\d+:\d+:\d+\.\d+),", ln)
        assert m
        spans.append((to_cs(m.group(1)), to_cs(m.group(2))))

    for i in range(len(spans)):
        s, e = spans[i]
        assert e > s
        if i + 1 < len(spans):
            next_s, _ = spans[i + 1]
            assert e <= next_s, f"Overlap detected between event {i} ({spans[i]}) and {i+1} ({spans[i+1]})"
