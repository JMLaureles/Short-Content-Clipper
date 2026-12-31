from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


DEFAULT_PROMPT = (
    "Turn my long video into an engaging, self-contained short (9:16, 30–60 seconds). "
    "Identify the most compelling moments and organize them around a clear central idea, event, or experience. "
    "Open with a strong moment from the original video and add concise, attention-grabbing hook text when it strengthens the opening. "
    "Remove unnecessary pauses, repetition, and irrelevant footage, and preserve the context needed to understand the story. "
    "Do not add any lists. Keep the pacing natural and finish with a satisfying ending."
)


class TimeSegment(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)


class WordToken(BaseModel):
    id: int
    start: float = Field(ge=0)
    end: float = Field(ge=0)
    text: str


class TranscriptSegment(BaseModel):
    id: int
    start: float = Field(ge=0)
    end: float = Field(ge=0)
    text: str


class TranscriptData(BaseModel):
    project_id: str
    language: str = "en"
    full_text: str = ""
    words: list[WordToken] = Field(default_factory=list)
    segments: list[TranscriptSegment] = Field(default_factory=list)


class CaptionOverride(BaseModel):
    """Per-word override keyed by WordToken.id as string."""
    word_texts: dict[str, str] = Field(default_factory=dict)
    hidden_word_ids: list[int] = Field(default_factory=list)
    uppercase: bool | None = None
    words_per_line: int | None = Field(default=None, ge=1, le=8)


class EditedWord(BaseModel):
    """Per-clip editable caption word supporting rewrites, timing shifts, and added missed words."""
    id: str
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    text: str
    hidden: bool = False
    is_custom: bool = False


class SocialMetadata(BaseModel):
    title: str = ""
    description: str = ""
    hashtags: list[str] = Field(default_factory=list)


class ClipModel(BaseModel):
    id: str
    project_id: str
    layer_index: int
    title: str
    hook_text: str = ""
    reason: str = ""
    score: int = Field(default=75, ge=0, le=100)
    segments: list[TimeSegment] = Field(default_factory=list)
    start_time: float
    end_time: float
    enabled: bool = True
    aspect_preset: str = "9:16"
    output_width: int = Field(default=1080, ge=320, le=3840)
    output_height: int = Field(default=1920, ge=320, le=3840)
    crop_mode: Literal["crop", "blur"] = "crop"
    crop_x: float = Field(default=0.0, ge=-1.0, le=1.0)
    crop_y: float = Field(default=0.0, ge=-1.0, le=1.0)
    caption_template_id: str = "hormozi_pop"
    caption_scale: float = Field(default=1.0, ge=0.5, le=1.8)
    caption_y_pct: float = Field(default=78.0, ge=10.0, le=92.0)
    caption_overrides: CaptionOverride = Field(default_factory=CaptionOverride)
    edited_words: list[EditedWord] | None = None
    social_meta: SocialMetadata | None = None
    hook_enabled: bool = True
    hook_duration: float = Field(default=3.0, ge=0.5, le=10.0)
    auto_trim_pauses: bool = False
    pause_threshold: float = Field(default=0.75, ge=0.3, le=3.0)
    export_path: str | None = None
    export_url: str | None = None
    updated_at: str = ""


class ClipCreateRequest(BaseModel):
    title: str = "Manual Clip"
    start_time: float = Field(ge=0)
    end_time: float = Field(gt=0)
    hook_text: str = ""
    caption_template_id: str = "hormozi_pop"
    aspect_preset: str = "9:16"
    output_width: int = Field(default=1080, ge=320, le=3840)
    output_height: int = Field(default=1920, ge=320, le=3840)


class ClipUpdateRequest(BaseModel):
    title: str | None = None
    hook_text: str | None = None
    reason: str | None = None
    start_time: float | None = Field(default=None, ge=0)
    end_time: float | None = Field(default=None, gt=0)
    segments: list[TimeSegment] | None = None
    enabled: bool | None = None
    aspect_preset: str | None = None
    output_width: int | None = Field(default=None, ge=320, le=3840)
    output_height: int | None = Field(default=None, ge=320, le=3840)
    crop_mode: Literal["crop", "blur"] | None = None
    crop_x: float | None = Field(default=None, ge=-1.0, le=1.0)
    crop_y: float | None = Field(default=None, ge=-1.0, le=1.0)
    caption_template_id: str | None = None
    caption_scale: float | None = Field(default=None, ge=0.5, le=1.8)
    caption_y_pct: float | None = Field(default=None, ge=10.0, le=92.0)
    caption_overrides: CaptionOverride | None = None
    edited_words: list[EditedWord] | None = None
    social_meta: SocialMetadata | None = None
    hook_enabled: bool | None = None
    hook_duration: float | None = Field(default=None, ge=0.5, le=10.0)
    auto_trim_pauses: bool | None = None
    pause_threshold: float | None = Field(default=None, ge=0.3, le=3.0)


class SplitClipRequest(BaseModel):
    split_time: float = Field(gt=0)


class AIEditRequest(BaseModel):
    instruction: str
    provider: Literal["ollama", "gemini"] | None = None
    model: str | None = None


class AIEditProposal(BaseModel):
    summary: str
    new_title: str | None = None
    new_hook_text: str | None = None
    hook_enabled: bool | None = None
    new_start_time: float | None = None
    new_end_time: float | None = None
    new_segments: list[TimeSegment] | None = None
    caption_template_id: str | None = None
    caption_scale: float | None = None
    caption_y_pct: float | None = None
    word_updates: dict[str, str] = Field(default_factory=dict)
    hide_word_ids: list[str] = Field(default_factory=list)


class ProjectModel(BaseModel):
    id: str
    title: str
    source_type: Literal["upload", "youtube"]
    source_url: str | None = None
    video_path: str | None = None
    video_url: str | None = None
    audio_path: str | None = None
    duration: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 30.0
    status: str = "created"
    prompt: str = DEFAULT_PROMPT
    provider: Literal["ollama", "gemini"] = "ollama"
    model: str = "qwen3.5:4b"
    mode: Literal["multi", "single"] = "multi"
    min_duration: float = 25.0
    max_duration: float = 60.0
    max_clips: int = 5
    created_at: str = ""
    clip_count: int = 0
    latest_job_id: str | None = None


class ProjectDetailResponse(BaseModel):
    project: ProjectModel
    clips: list[ClipModel]
    transcript: TranscriptData | None = None
    latest_job: JobModel | None = None


class YouTubeProjectRequest(BaseModel):
    url: str
    title: str | None = None
    prompt: str = DEFAULT_PROMPT
    provider: Literal["ollama", "gemini"] = "ollama"
    model: str | None = None
    mode: Literal["multi", "single"] = "multi"
    min_duration: float = Field(default=25.0, ge=5.0, le=180.0)
    max_duration: float = Field(default=60.0, ge=10.0, le=180.0)
    max_clips: int = Field(default=5, ge=1, le=15)


class ReanalyzeRequest(BaseModel):
    prompt: str = DEFAULT_PROMPT
    provider: Literal["ollama", "gemini"] = "ollama"
    model: str | None = None
    mode: Literal["multi", "single"] = "multi"
    min_duration: float = Field(default=25.0, ge=5.0, le=180.0)
    max_duration: float = Field(default=60.0, ge=10.0, le=180.0)
    max_clips: int = Field(default=5, ge=1, le=15)


class JobModel(BaseModel):
    id: str
    project_id: str
    kind: Literal["process", "reanalyze", "export"]
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    stage: str = "queued"
    progress: float = Field(default=0.0, ge=0.0, le=100.0)
    message: str = ""
    error: str | None = None
    result: dict | None = None
    created_at: str = ""
    updated_at: str = ""


class ExportRequest(BaseModel):
    clip_ids: list[str] | None = None


class SettingsUpdateRequest(BaseModel):
    ollama_base_url: str | None = None
    ollama_model: str | None = None
    gemini_api_key: str | None = None
    gemini_model: str | None = None
    whisper_model: str | None = None


class SettingsStatusResponse(BaseModel):
    ffmpeg_available: bool
    ffmpeg_path: str | None
    ffprobe_available: bool
    ollama_available: bool
    ollama_base_url: str
    ollama_model: str
    ollama_models: list[str]
    gemini_configured: bool
    gemini_model: str
    whisper_model: str
    cuda_available: bool
    cuda_device_count: int
