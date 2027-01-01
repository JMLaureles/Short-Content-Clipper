from __future__ import annotations

import textwrap
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ..models import ClipModel, TimeSegment, WordToken


@dataclass(frozen=True)
class CaptionTemplate:
    id: str
    name: str
    description: str
    font_name: str
    font_size: int  # ASS playres 1080x1920
    primary_color: str  # hex #RRGGBB
    highlight_color: str  # hex #RRGGBB
    outline_color: str  # hex #RRGGBB
    outline_width: float
    shadow: float
    uppercase: bool
    words_per_line: int
    alignment: int  # ASS numpad alignment (2=bottom-center, 5=mid-center)
    margin_v: int
    bold: bool
    bg_box: bool = False
    bg_color: str = "#000000"
    bg_alpha: int = 150  # 0 opaque .. 255 transparent
    pop_scale: int = 114  # percentage for active word


CAPTION_TEMPLATES: dict[str, CaptionTemplate] = {
    "hormozi_pop": CaptionTemplate(
        id="hormozi_pop",
        name="Hormozi Pop",
        description="Bold uppercase with bright yellow active word pop",
        font_name="Arial Black",
        font_size=84,
        primary_color="#FFFFFF",
        highlight_color="#FFE600",
        outline_color="#000000",
        outline_width=7,
        shadow=4,
        uppercase=True,
        words_per_line=3,
        alignment=2,
        margin_v=430,
        bold=True,
        pop_scale=116,
    ),
    "karaoke_glow": CaptionTemplate(
        id="karaoke_glow",
        name="Karaoke Glow",
        description="Crisp white text with vibrant emerald active highlight",
        font_name="Arial",
        font_size=76,
        primary_color="#E5E7EB",
        highlight_color="#34D399",
        outline_color="#0A0F1A",
        outline_width=6,
        shadow=5,
        uppercase=True,
        words_per_line=4,
        alignment=2,
        margin_v=400,
        bold=True,
        pop_scale=110,
    ),
    "clean_minimal": CaptionTemplate(
        id="clean_minimal",
        name="Clean Minimal",
        description="Modern white subtitle inside a translucent dark pill",
        font_name="Segoe UI",
        font_size=62,
        primary_color="#FFFFFF",
        highlight_color="#60A5FA",
        outline_color="#000000",
        outline_width=2,
        shadow=0,
        uppercase=False,
        words_per_line=5,
        alignment=2,
        margin_v=360,
        bold=True,
        bg_box=True,
        bg_color="#0B0F19",
        bg_alpha=120,
        pop_scale=104,
    ),
    "neon_punch": CaptionTemplate(
        id="neon_punch",
        name="Neon Punch",
        description="High-contrast electric cyan highlight with heavy outline",
        font_name="Impact",
        font_size=86,
        primary_color="#FFFFFF",
        highlight_color="#22D3EE",
        outline_color="#09090B",
        outline_width=8,
        shadow=6,
        uppercase=True,
        words_per_line=3,
        alignment=2,
        margin_v=440,
        bold=True,
        pop_scale=118,
    ),
    "editorial": CaptionTemplate(
        id="editorial",
        name="Editorial",
        description="Calm, readable lower-third captions in sentence case",
        font_name="Georgia",
        font_size=60,
        primary_color="#F8FAFC",
        highlight_color="#FBBF24",
        outline_color="#0F172A",
        outline_width=4,
        shadow=3,
        uppercase=False,
        words_per_line=6,
        alignment=2,
        margin_v=320,
        bold=False,
        pop_scale=103,
    ),
    "word_by_word": CaptionTemplate(
        id="word_by_word",
        name="Word-by-Word",
        description="Single punchy centered word synced tightly to speech",
        font_name="Arial Black",
        font_size=108,
        primary_color="#FFFFFF",
        highlight_color="#FF4D6D",
        outline_color="#000000",
        outline_width=9,
        shadow=5,
        uppercase=True,
        words_per_line=1,
        alignment=5,
        margin_v=0,
        bold=True,
        pop_scale=118,
    ),
}


def get_template(template_id: str) -> CaptionTemplate:
    return CAPTION_TEMPLATES.get(template_id, CAPTION_TEMPLATES["hormozi_pop"])


def hex_to_ass_color(hex_color: str, alpha: int = 0) -> str:
    """Convert #RRGGBB + alpha (0=opaque, 255=transparent) to ASS &HAABBGGRR."""
    h = hex_color.lstrip("#")
    if len(h) != 6:
        h = "FFFFFF"
    r, g, b = h[0:2], h[2:4], h[4:6]
    a = max(0, min(255, int(alpha)))
    return f"&H{a:02X}{b.upper()}{g.upper()}{r.upper()}"


def format_ass_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    cs = int(round((seconds - int(seconds)) * 100))
    if cs >= 100:
        cs -= 100
        secs += 1
    if secs >= 60:
        secs -= 60
        mins += 1
    if mins >= 60:
        mins -= 60
        hrs += 1
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def escape_ass_text(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace("{", "\\{")
        .replace("}", "\\}")
        .replace("\r\n", "\\N")
        .replace("\n", "\\N")
    )


def compute_effective_segments(clip: ClipModel, words: list[WordToken]) -> list[TimeSegment]:
    """Return ordered clip segments, optionally splitting out long silences."""
    base_segments = clip.segments or [TimeSegment(start=clip.start_time, end=clip.end_time)]
    cleaned = [TimeSegment(start=s.start, end=s.end) for s in base_segments if s.end > s.start + 0.05]
    if not cleaned:
        cleaned = [TimeSegment(start=clip.start_time, end=max(clip.start_time + 0.5, clip.end_time))]

    if not clip.auto_trim_pauses or not words:
        return cleaned

    threshold = max(0.3, float(clip.pause_threshold))
    pad = 0.12
    result: list[TimeSegment] = []

    for seg in cleaned:
        seg_words = [w for w in words if w.end > seg.start and w.start < seg.end]
        if len(seg_words) < 2:
            result.append(seg)
            continue

        cur_start = max(seg.start, seg_words[0].start - pad)
        cur_end = min(seg.end, seg_words[0].end + pad)

        for w in seg_words[1:]:
            w_start = max(seg.start, w.start - pad)
            w_end = min(seg.end, w.end + pad)
            gap = w.start - (cur_end - pad)
            if gap > threshold:
                if cur_end > cur_start + 0.08:
                    result.append(TimeSegment(start=round(cur_start, 3), end=round(cur_end, 3)))
                cur_start = w_start
                cur_end = w_end
            else:
                cur_end = max(cur_end, w_end)

        if cur_end > cur_start + 0.08:
            result.append(TimeSegment(start=round(cur_start, 3), end=round(cur_end, 3)))

    return result or cleaned


def collect_remapped_words(
    clip: ClipModel,
    words: list[WordToken],
    effective_segments: list[TimeSegment],
) -> list[dict[str, Any]]:
    """Map source transcript words onto exported clip timeline (starting at 0.0s)."""
    overrides = clip.caption_overrides
    hidden = set(overrides.hidden_word_ids or [])
    remapped: list[dict[str, Any]] = []
    offset = 0.0

    for seg in effective_segments:
        seg_dur = max(0.0, seg.end - seg.start)
        for w in words:
            if w.id in hidden:
                continue
            mid = (w.start + w.end) / 2.0
            if mid < seg.start or mid > seg.end:
                continue
            text = overrides.word_texts.get(str(w.id), w.text).strip()
            if not text:
                continue
            rel_start = max(0.0, w.start - seg.start) + offset
            rel_end = min(seg_dur, max(w.end - seg.start, rel_start - offset + 0.05)) + offset
            remapped.append(
                {
                    "id": w.id,
                    "start": round(rel_start, 3),
                    "end": round(max(rel_end, rel_start + 0.05), 3),
                    "text": text,
                }
            )
        offset += seg_dur

    return remapped


def group_words_into_lines(
    remapped_words: list[dict[str, Any]],
    words_per_line: int,
    max_gap: float = 0.65,
) -> list[list[dict[str, Any]]]:
    if not remapped_words:
        return []
    groups: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []

    for w in remapped_words:
        should_break = False
        if current:
            prev = current[-1]
            if len(current) >= words_per_line:
                should_break = True
            elif w["start"] - prev["end"] > max_gap:
                should_break = True
            elif prev["text"][-1:] in ".!?" and len(current) >= max(1, words_per_line - 1):
                should_break = True
        if should_break:
            groups.append(current)
            current = [w]
        else:
            current.append(w)
    if current:
        groups.append(current)
    return groups


def generate_ass_subtitles(
    clip: ClipModel,
    words: list[WordToken],
    output_path: Path,
    effective_segments: list[TimeSegment] | None = None,
    include_speech_captions: bool = True,
    output_width: int = 1080,
    output_height: int = 1920,
) -> Path:
    tpl = get_template(clip.caption_template_id)
    segs = effective_segments or compute_effective_segments(clip, words)
    total_duration = sum(max(0.0, s.end - s.start) for s in segs)

    remapped = collect_remapped_words(clip, words, segs) if include_speech_captions else []
    overrides = clip.caption_overrides
    uppercase = tpl.uppercase if overrides.uppercase is None else bool(overrides.uppercase)
    words_per_line = overrides.words_per_line or tpl.words_per_line

    primary_ass = hex_to_ass_color(tpl.primary_color, 0)
    highlight_ass = hex_to_ass_color(tpl.highlight_color, 0)
    outline_ass = hex_to_ass_color(tpl.outline_color, 0)
    back_ass = hex_to_ass_color(tpl.bg_color, tpl.bg_alpha if tpl.bg_box else 160)
    border_style = 3 if tpl.bg_box else 1
    bold_flag = -1 if tpl.bold else 0
    scale = output_height / 1920
    font_size = max(1, round(tpl.font_size * scale))
    margin_x = round(70 * output_width / 1080)
    margin_v = round(tpl.margin_v * scale)

    lines: list[str] = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {output_width}",
        f"PlayResY: {output_height}",
        "WrapStyle: 2",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        (
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, "
            "OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
            "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, "
            "Alignment, MarginL, MarginR, MarginV, Encoding"
        ),
        (
            f"Style: Caption,{tpl.font_name},{font_size},"
            f"{primary_ass},{highlight_ass},{outline_ass},{back_ass},"
            f"{bold_flag},0,0,0,100,100,0,0,{border_style},{tpl.outline_width * scale:.1f},{tpl.shadow * scale:.1f},"
            f"{tpl.alignment},{margin_x},{margin_x},{margin_v},1"
        ),
        # Hook banner style rendered cleanly in top safe zone without Windows drawtext escaping issues
        (
            f"Style: Hook,Arial Black,{max(1, round(58 * scale * max(0.5, min(2.0, clip.hook_canvas_height / 0.12))))},&H00FFFFFF,&H00FFFFFF,&H00000000,&H66000000,"
            f"-1,0,0,0,100,100,0,0,3,{18 * scale:.1f},0,5,{margin_x},{margin_x},{margin_v},1"
        ),
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]

    # Optional opening hook text overlay (explicitly wrapped since WrapStyle: 2)
    if clip.hook_enabled and clip.hook_visible and clip.hook_text.strip():
        wrap_width = max(
            8,
            round(26 * max(0.05, min(1.0, clip.hook_canvas_width))),
        )
        wrapped_hook = r"\N".join(
            escape_ass_text(line)
            for line in textwrap.wrap(clip.hook_text.strip(), width=wrap_width)
        )
        hook_start = clip.hook_start_time if clip.hook_start_time is not None else clip.start_time
        hook_end = clip.hook_end_time if clip.hook_end_time is not None else min(
            clip.end_time,
            hook_start + clip.hook_duration,
        )
        output_offset = 0.0
        for segment in segs:
            intersection_start = max(hook_start, segment.start)
            intersection_end = min(hook_end, segment.end)
            if intersection_end > intersection_start:
                remapped_start = output_offset + (intersection_start - segment.start)
                remapped_end = output_offset + (intersection_end - segment.start)
                lines.append(
                    f"Dialogue: 2,{format_ass_time(remapped_start)},{format_ass_time(remapped_end)},Hook,,0,0,0,,"
                    f"{{\\fad(120,250)\\pos("
                    f"{((clip.hook_canvas_x + clip.hook_canvas_width / 2) * output_width):.1f},"
                    f"{((clip.hook_canvas_y + clip.hook_canvas_height / 2) * output_height):.1f}"
                    f")\\frz({clip.hook_rotation:.1f})}}{wrapped_hook}"
                )
            output_offset += segment.end - segment.start

    # Word-by-word active-highlighted caption events (strictly non-overlapping, fixed line layout)
    groups = group_words_into_lines(remapped, words_per_line=words_per_line)

    # Build a flat list of (group, active_idx, start_cs, raw_end_cs) in centiseconds
    # so rounding in format_ass_time() can never create accidental overlaps.
    flat_events: list[tuple[list[dict[str, Any]], int, int, int]] = []
    for g_idx, group in enumerate(groups):
        for i, active_word in enumerate(group):
            ev_start_cs = max(0, int(round(active_word["start"] * 100)))
            if i + 1 < len(group):
                raw_end_sec = max(active_word["end"], group[i + 1]["start"])
            else:
                raw_end_sec = active_word["end"] + 0.08
                if g_idx + 1 < len(groups):
                    raw_end_sec = min(raw_end_sec, groups[g_idx + 1][0]["start"])
            ev_end_cs = max(ev_start_cs + 1, int(round(raw_end_sec * 100)))
            flat_events.append((group, i, ev_start_cs, ev_end_cs))

    # Enforce strict monotonic non-overlap between every consecutive caption event
    clamped_events: list[tuple[list[dict[str, Any]], int, int, int]] = []
    for idx, (group, active_i, start_cs, end_cs) in enumerate(flat_events):
        if idx > 0:
            prev_start_cs = clamped_events[-1][2]
            if start_cs <= prev_start_cs:
                start_cs = prev_start_cs + 1
        if idx + 1 < len(flat_events):
            next_start_cs = max(start_cs + 1, flat_events[idx + 1][2])
            if end_cs > next_start_cs:
                end_cs = next_start_cs
        if end_cs <= start_cs:
            end_cs = start_cs + 1
        clamped_events.append((group, active_i, start_cs, end_cs))

    # Pre-compute fixed explicit line break positions per group so libass never
    # toggles between 1 line and 2 lines when the active word highlights.
    usable_width_px = output_width - 2 * margin_x
    avg_char_factor = 0.66 if uppercase else 0.54
    max_chars_per_line = max(8, int(usable_width_px / max(1.0, tpl.font_size * avg_char_factor)))

    def _layout_group_lines(group: list[dict[str, Any]]) -> list[list[tuple[int, str]]]:
        rendered: list[list[tuple[int, str]]] = []
        cur_line: list[tuple[int, str]] = []
        cur_len = 0
        for j, w in enumerate(group):
            raw_text = w["text"].upper() if uppercase else w["text"]
            needed = len(raw_text) + (1 if cur_line else 0)
            if cur_line and cur_len + needed > max_chars_per_line:
                rendered.append(cur_line)
                cur_line = [(j, raw_text)]
                cur_len = len(raw_text)
            else:
                cur_line.append((j, raw_text))
                cur_len += needed
        if cur_line:
            rendered.append(cur_line)
        return rendered

    # Cache per-group layout keyed by id(group)
    group_layouts: dict[int, list[list[tuple[int, str]]]] = {
        id(g): _layout_group_lines(g) for g in groups
    }

    for group, active_i, start_cs, end_cs in clamped_events:
        ass_lines: list[str] = []
        for line_items in group_layouts[id(group)]:
            parts: list[str] = []
            for j, raw_text in line_items:
                safe_text = escape_ass_text(raw_text)
                if j == active_i:
                    if tpl.id == "word_by_word":
                        scale = tpl.pop_scale
                        parts.append(
                            f"{{\\c{highlight_ass}\\fscx{scale}\\fscy{scale}"
                            f"\\t(0,110,\\fscx100\\fscy100)}}{safe_text}"
                        )
                    else:
                        # Color + subtle border pulse without changing glyph width,
                        # preventing horizontal jitter and line-wrap flicker.
                        base_bord = tpl.outline_width
                        pulse_bord = round(base_bord + 1.8, 1)
                        parts.append(
                            f"{{\\c{highlight_ass}\\bord{pulse_bord}"
                            f"\\t(0,110,\\bord{base_bord})}}{safe_text}"
                            f"{{\\c{primary_ass}\\bord{base_bord}}}"
                        )
                else:
                    parts.append(safe_text)
            ass_lines.append(" ".join(parts))

        text_payload = r"\N".join(ass_lines)
        lines.append(
            f"Dialogue: 1,{format_ass_time(start_cs / 100.0)},{format_ass_time(end_cs / 100.0)},Caption,,0,0,0,,{text_payload}"
        )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return output_path


def escape_ffmpeg_filter_path(path: Path) -> str:
    """Escape a filesystem path for use inside FFmpeg's `ass=...` filter argument."""
    posix = path.resolve().as_posix()
    posix = posix.replace(":", r"\:")
    posix = posix.replace("'", r"\'")
    posix = posix.replace("[", r"\[")
    posix = posix.replace("]", r"\]")
    return posix
