from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator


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


class CaptionCue(BaseModel):
    id: int | None = Field(default=None, ge=0)
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    text: str = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def validate_cue(self) -> "CaptionCue":
        if self.end <= self.start:
            raise ValueError("Caption cue end must be after its start.")
        if not self.text.strip():
            raise ValueError("Caption cue text cannot be blank.")
        return self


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
    source_sha256: str | None = Field(default=None, exclude=True)
    requested_mode: Literal["auto", "specified"] | None = Field(default=None, exclude=True)
    requested_language: str | None = Field(default=None, exclude=True)


class CaptionOverride(BaseModel):
    """Per-word override keyed by WordToken.id as string."""
    word_texts: dict[str, str] = Field(default_factory=dict)
    hidden_word_ids: list[int] = Field(default_factory=list)
    uppercase: bool | None = None
    words_per_line: int | None = Field(default=None, ge=1, le=8)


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
    muted: bool = False
    crop_mode: Literal["crop", "blur"] = "crop"
    crop_x: float = Field(default=0.0, ge=-1.0, le=1.0)
    caption_template_id: str = "hormozi_pop"
    caption_overrides: CaptionOverride = Field(default_factory=CaptionOverride)
    hook_enabled: bool = True
    hook_duration: float = Field(default=3.0, ge=0.5, le=10.0)
    hook_track_id: int = Field(default=0, ge=0)
    hook_visible: bool = True
    hook_start_time: float | None = Field(default=None, ge=0)
    hook_end_time: float | None = Field(default=None, gt=0)
    hook_canvas_x: float = Field(default=0.1, ge=0, le=1)
    hook_canvas_y: float = Field(default=0.12, ge=0, le=1)
    hook_canvas_width: float = Field(default=0.8, gt=0, le=1)
    hook_canvas_height: float = Field(default=0.12, gt=0, le=1)
    hook_rotation: float = Field(default=0.0, ge=-180, le=180)
    auto_trim_pauses: bool = False
    pause_threshold: float = Field(default=0.75, ge=0.3, le=3.0)
    export_path: str | None = None
    export_url: str | None = None
    updated_at: str = ""


class AIEditProposal(BaseModel):
    id: str
    project_id: str
    source_job_id: str
    kind: Literal["replace_clips"]
    status: Literal["pending", "applied", "discarded", "undone"]
    requested_clip_count: int = Field(ge=1, le=15)
    achieved_clip_count: int = Field(ge=0, le=15)
    shortfall_reason: str | None = None
    before_clips: list[ClipModel] = Field(default_factory=list)
    after_clips: list[ClipModel] = Field(default_factory=list)
    created_at: str = ""
    updated_at: str = ""

    @model_validator(mode="after")
    def validate_clip_snapshots(self) -> "AIEditProposal":
        if self.achieved_clip_count != len(self.after_clips):
            raise ValueError("Proposal achieved count must match its proposed clips.")
        if len({clip.id for clip in self.before_clips}) != len(self.before_clips):
            raise ValueError("Proposal before snapshot contains duplicate clip IDs.")
        if len({clip.id for clip in self.after_clips}) != len(self.after_clips):
            raise ValueError("Proposal after snapshot contains duplicate clip IDs.")
        if self.achieved_clip_count > self.requested_clip_count:
            raise ValueError("Proposal cannot exceed the requested clip count.")
        return self


class ProjectAssetModel(BaseModel):
    id: str
    project_id: str
    asset_type: Literal["footage", "image", "audio"]
    filename: str
    description: str = ""
    mime_type: str
    size_bytes: int = Field(ge=0)
    duration: float = Field(default=0.0, ge=0)
    width: int = Field(default=0, ge=0)
    height: int = Field(default=0, ge=0)
    path: str = Field(exclude=True)
    asset_url: str
    created_at: str = ""


class ProjectAssetUpdateRequest(BaseModel):
    description: str = Field(max_length=500)


class AssetPlacementModel(BaseModel):
    id: str
    project_id: str
    asset_id: str
    asset_type: Literal["footage", "image", "audio"]
    filename: str
    asset_url: str
    start_time: float = Field(ge=0)
    end_time: float = Field(gt=0)
    asset_start_time: float = Field(default=0.0, ge=0)
    volume: float = Field(default=1.0, ge=0, le=1.0)
    canvas_x: float = Field(default=0.35, ge=0, le=1)
    canvas_y: float = Field(default=0.35, ge=0, le=1)
    canvas_width: float = Field(default=0.3, gt=0, le=1)
    canvas_height: float = Field(default=0.3, gt=0, le=1)
    opacity: float = Field(default=1.0, ge=0, le=1)
    enabled: bool = True
    track_id: int = Field(default=0, ge=0)
    z_index: int = Field(default=0, ge=0)
    created_at: str = ""
    updated_at: str = ""

    @model_validator(mode="after")
    def validate_placement(self) -> "AssetPlacementModel":
        if self.end_time <= self.start_time:
            raise ValueError("Placement end time must be after its start time.")
        if self.canvas_x + self.canvas_width > 1 or self.canvas_y + self.canvas_height > 1:
            raise ValueError("Asset transform must fit within the output canvas.")
        return self


class AssetPlacementCreateRequest(BaseModel):
    asset_id: str
    start_time: float = Field(ge=0)
    end_time: float = Field(gt=0)
    asset_start_time: float = Field(default=0.0, ge=0)
    volume: float = Field(default=1.0, ge=0, le=1.0)
    canvas_x: float = Field(default=0.35, ge=0, le=1)
    canvas_y: float = Field(default=0.35, ge=0, le=1)
    canvas_width: float = Field(default=0.3, gt=0, le=1)
    canvas_height: float = Field(default=0.3, gt=0, le=1)
    opacity: float = Field(default=1.0, ge=0, le=1)
    track_id: int = Field(default=0, ge=0)
    z_index: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def validate_placement(self) -> "AssetPlacementCreateRequest":
        if self.end_time <= self.start_time:
            raise ValueError("Placement end time must be after its start time.")
        if self.canvas_x + self.canvas_width > 1 or self.canvas_y + self.canvas_height > 1:
            raise ValueError("Asset transform must fit within the output canvas.")
        return self


class AssetPlacementUpdateRequest(BaseModel):
    start_time: float | None = Field(default=None, ge=0)
    end_time: float | None = Field(default=None, gt=0)
    asset_start_time: float | None = Field(default=None, ge=0)
    volume: float | None = Field(default=None, ge=0, le=1.0)
    canvas_x: float | None = Field(default=None, ge=0, le=1)
    canvas_y: float | None = Field(default=None, ge=0, le=1)
    canvas_width: float | None = Field(default=None, gt=0, le=1)
    canvas_height: float | None = Field(default=None, gt=0, le=1)
    opacity: float | None = Field(default=None, ge=0, le=1)
    enabled: bool | None = None
    track_id: int | None = Field(default=None, ge=0)
    z_index: int | None = Field(default=None, ge=0)


class ClipCreateRequest(BaseModel):
    id: str | None = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    layer_index: int | None = Field(default=None, ge=0)
    title: str = "Manual Clip"
    start_time: float = Field(ge=0)
    end_time: float = Field(gt=0)
    hook_text: str = ""
    caption_template_id: str = "hormozi_pop"


class ClipUpdateRequest(BaseModel):
    layer_index: int | None = Field(default=None, ge=0)
    title: str | None = None
    hook_text: str | None = None
    reason: str | None = None
    start_time: float | None = Field(default=None, ge=0)
    end_time: float | None = Field(default=None, gt=0)
    segments: list[TimeSegment] | None = None
    enabled: bool | None = None
    muted: bool | None = None
    crop_mode: Literal["crop", "blur"] | None = None
    crop_x: float | None = Field(default=None, ge=-1.0, le=1.0)
    caption_template_id: str | None = None
    caption_overrides: CaptionOverride | None = None
    hook_enabled: bool | None = None
    hook_duration: float | None = Field(default=None, ge=0.5, le=10.0)
    hook_track_id: int | None = Field(default=None, ge=0)
    hook_visible: bool | None = None
    hook_start_time: float | None = Field(default=None, ge=0)
    hook_end_time: float | None = Field(default=None, gt=0)
    hook_canvas_x: float | None = Field(default=None, ge=0, le=1)
    hook_canvas_y: float | None = Field(default=None, ge=0, le=1)
    hook_canvas_width: float | None = Field(default=None, gt=0, le=1)
    hook_canvas_height: float | None = Field(default=None, gt=0, le=1)
    hook_rotation: float | None = Field(default=None, ge=-180, le=180)
    auto_trim_pauses: bool | None = None
    pause_threshold: float | None = Field(default=None, ge=0.3, le=3.0)
    score: int | None = Field(default=None, ge=0, le=100)


class SplitClipRequest(BaseModel):
    split_time: float = Field(ge=0)


class ClipSplitResponse(BaseModel):
    left: ClipModel
    right: ClipModel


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
    output_width: int = Field(default=1080, ge=2, le=7680)
    output_height: int = Field(default=1920, ge=2, le=7680)
    fps: float = 30.0
    status: str = "created"
    prompt: str = DEFAULT_PROMPT
    provider: Literal["ollama", "gemini"] = "ollama"
    model: str = "qwen3.5:4b"
    mode: Literal["multi", "single"] = "multi"
    min_duration: float = 25.0
    max_duration: float = 60.0
    max_clips: int = 5
    overlap_threshold: float = Field(default=0.75, ge=0.35, le=0.95)
    transcription_mode: Literal["auto", "specified", "off"] = "auto"
    transcription_language: str | None = None
    transcription_status: Literal["pending", "running", "completed", "skipped", "failed"] = "pending"
    captions_enabled: bool = True
    highlight_analysis_status: Literal[
        "pending", "transcript_ai", "fallback_no_transcript", "fallback_no_candidates"
    ] = "pending"
    analysis_mode: Literal["transcript", "visual", "combined"] = "transcript"
    frame_interval_seconds: float = Field(default=2.0, ge=0.25, le=60.0)
    frame_max_count: int = Field(default=24, ge=1, le=120)
    created_at: str = ""
    clip_count: int = 0
    latest_job_id: str | None = None

    @model_validator(mode="after")
    def validate_output_dimensions(self) -> "ProjectModel":
        _validate_output_dimensions(self.output_width, self.output_height)
        return self


class ProjectDetailResponse(BaseModel):
    project: ProjectModel
    clips: list[ClipModel]
    transcript: TranscriptData | None = None
    caption_cues: list[CaptionCue] = Field(default_factory=list)
    latest_job: JobModel | None = None
    ai_proposals: list[AIEditProposal] = Field(default_factory=list)
    assets: list[ProjectAssetModel] = Field(default_factory=list)
    asset_placements: list[AssetPlacementModel] = Field(default_factory=list)


class ProposalActionResponse(BaseModel):
    proposal: AIEditProposal
    clips: list[ClipModel]


class CaptionCueTrackUpdateRequest(BaseModel):
    cues: list[CaptionCue] = Field(max_length=5000)

    @model_validator(mode="after")
    def validate_unique_ids(self) -> "CaptionCueTrackUpdateRequest":
        ids = [cue.id for cue in self.cues if cue.id is not None]
        if len(ids) != len(set(ids)):
            raise ValueError("Caption cue IDs must be unique.")
        return self


class AnalysisSettingsRequest(BaseModel):
    analysis_mode: Literal["transcript", "visual", "combined"] = "transcript"
    frame_interval_seconds: float = Field(default=2.0, ge=0.25, le=60.0)
    frame_max_count: int = Field(default=24, ge=1, le=120)


class TimelineRestoreRequest(BaseModel):
    clips: list[ClipModel] = Field(default_factory=list)
    caption_cues: list[CaptionCue] = Field(default_factory=list)
    placements: list[AssetPlacementModel] = Field(default_factory=list)


class SkippedAssetPlacement(BaseModel):
    id: str
    asset_id: str
    filename: str


class TimelineRestoreResponse(BaseModel):
    detail: "ProjectDetailResponse"
    skipped_asset_placements: list[SkippedAssetPlacement] = Field(default_factory=list)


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
    overlap_threshold: float = Field(default=0.75, ge=0.35, le=0.95)
    transcription_mode: Literal["auto", "specified", "off"] = "auto"
    transcription_language: str | None = Field(default=None, min_length=2, max_length=20)
    captions_enabled: bool = True
    output_width: int = Field(default=1080, ge=2, le=7680)
    output_height: int = Field(default=1920, ge=2, le=7680)

    @model_validator(mode="after")
    def validate_transcription_options(self) -> "YouTubeProjectRequest":
        _validate_transcription_options(self.transcription_mode, self.transcription_language)
        _validate_output_dimensions(self.output_width, self.output_height)
        return self


class OutputDimensionsRequest(BaseModel):
    output_width: int = Field(ge=2, le=7680)
    output_height: int = Field(ge=2, le=7680)

    @model_validator(mode="after")
    def validate_dimensions(self) -> "OutputDimensionsRequest":
        _validate_output_dimensions(self.output_width, self.output_height)
        return self


class ReanalyzeRequest(BaseModel):
    prompt: str = DEFAULT_PROMPT
    provider: Literal["ollama", "gemini"] = "ollama"
    model: str | None = None
    mode: Literal["multi", "single"] = "multi"
    min_duration: float = Field(default=25.0, ge=5.0, le=180.0)
    max_duration: float = Field(default=60.0, ge=10.0, le=180.0)
    max_clips: int = Field(default=5, ge=1, le=15)
    overlap_threshold: float = Field(default=0.75, ge=0.35, le=0.95)


class ProcessProjectRequest(BaseModel):
    transcription_mode: Literal["auto", "specified", "off"] | None = None
    transcription_language: str | None = Field(default=None, min_length=2, max_length=20)
    captions_enabled: bool | None = None
    force_retranscribe: bool = False

    @model_validator(mode="after")
    def validate_transcription_options(self) -> "ProcessProjectRequest":
        language = self.transcription_language
        if language and not language.replace("-", "").replace("_", "").isalnum():
            raise ValueError("transcription_language must be a language code such as 'ja'.")
        return self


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
    cancel_requested: bool = False
    force_retranscribe: bool = False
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


def _validate_transcription_options(mode: str, language: str | None) -> None:
    if mode == "specified" and not language:
        raise ValueError("A Whisper language is required when transcription_mode is 'specified'.")
    if mode != "specified" and language:
        raise ValueError("transcription_language is only valid when transcription_mode is 'specified'.")
    if language and not language.replace("-", "").replace("_", "").isalnum():
        raise ValueError("transcription_language must be a language code such as 'ja'.")


def _validate_output_dimensions(width: int, height: int) -> None:
    if width % 2 or height % 2:
        raise ValueError("Output width and height must be even numbers.")
    if width * height > 33_177_600:
        raise ValueError("Output dimensions exceed the supported 8K pixel limit.")
