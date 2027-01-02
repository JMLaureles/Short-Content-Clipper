export type AIProvider = "ollama" | "gemini";
export type ClipMode = "multi" | "single";
export type CropMode = "crop" | "blur";

export interface TimeSegment {
  start: number;
  end: number;
}

export interface WordToken {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface CaptionCue {
  id: number | null;
  start: number;
  end: number;
  text: string;
  track_id?: number;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface TranscriptData {
  project_id: string;
  language: string;
  full_text: string;
  words: WordToken[];
  segments: TranscriptSegment[];
}

export type TranscriptionMode = "auto" | "specified" | "off";
export type TranscriptionStatus = "pending" | "running" | "completed" | "skipped" | "failed";
export type AnalysisMode = "transcript" | "visual" | "combined";
export type HighlightAnalysisStatus =
  | "pending"
  | "transcript_ai"
  | "fallback_no_transcript"
  | "fallback_no_candidates";

export interface CaptionOverride {
  word_texts: Record<string, string>;
  hidden_word_ids: number[];
  uppercase?: boolean | null;
  words_per_line?: number | null;
}

export interface ClipModel {
  id: string;
  project_id: string;
  layer_index: number;
  title: string;
  hook_text: string;
  reason: string;
  score: number;
  segments: TimeSegment[];
  start_time: number;
  end_time: number;
  enabled: boolean;
  muted: boolean;
  crop_mode: CropMode;
  crop_x: number;
  caption_template_id: string;
  caption_overrides: CaptionOverride;
  hook_enabled: boolean;
  hook_duration: number;
  hook_track_id?: number;
  hook_visible?: boolean;
  hook_start_time?: number;
  hook_end_time?: number;
  hook_canvas_x?: number;
  hook_canvas_y?: number;
  hook_canvas_width?: number;
  hook_canvas_height?: number;
  hook_rotation?: number;
  auto_trim_pauses: boolean;
  pause_threshold: number;
  export_path: string | null;
  export_url: string | null;
  updated_at: string;
}

export interface AIEditProposal {
  id: string;
  project_id: string;
  source_job_id: string;
  kind: "replace_clips";
  status: "pending" | "applied" | "discarded" | "undone";
  requested_clip_count: number;
  achieved_clip_count: number;
  shortfall_reason: string | null;
  before_clips: ClipModel[];
  after_clips: ClipModel[];
  created_at: string;
  updated_at: string;
}

export type ProjectAssetType = "footage" | "image" | "audio";

export interface ProjectAssetModel {
  id: string;
  project_id: string;
  asset_type: ProjectAssetType;
  filename: string;
  description: string;
  mime_type: string;
  size_bytes: number;
  duration: number;
  width: number;
  height: number;
  asset_url: string;
  created_at: string;
}

export interface AssetPlacementModel {
  id: string;
  project_id: string;
  asset_id: string;
  asset_type: ProjectAssetType;
  filename: string;
  asset_url: string;
  start_time: number;
  end_time: number;
  asset_start_time: number;
  volume: number;
  canvas_x: number;
  canvas_y: number;
  canvas_width: number;
  canvas_height: number;
  opacity: number;
  enabled: boolean;
  track_id?: number;
  z_index?: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectModel {
  id: string;
  title: string;
  source_type: "upload" | "youtube";
  source_url: string | null;
  video_path: string | null;
  video_url: string | null;
  audio_path: string | null;
  duration: number;
  width: number;
  height: number;
  output_width: number;
  output_height: number;
  fps: number;
  status: string;
  prompt: string;
  provider: AIProvider;
  model: string;
  mode: ClipMode;
  min_duration: number;
  max_duration: number;
  max_clips: number;
  overlap_threshold: number;
  transcription_mode: TranscriptionMode;
  transcription_language: string | null;
  transcription_status: TranscriptionStatus;
  captions_enabled: boolean;
  highlight_analysis_status: HighlightAnalysisStatus;
  analysis_mode: AnalysisMode;
  frame_interval_seconds: number;
  frame_max_count: number;
  created_at: string;
  clip_count: number;
  latest_job_id: string | null;
}

export interface JobModel {
  id: string;
  project_id: string;
  kind: "process" | "reanalyze" | "export";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  stage: string;
  progress: number;
  message: string;
  error: string | null;
  result: {
    clip_count?: number;
    requested_clip_count?: number;
    achieved_clip_count?: number;
    shortfall_reason?: string | null;
    proposal_id?: string | null;
    highlight_analysis_status?: HighlightAnalysisStatus;
    requested_transcription_mode?: TranscriptionMode;
    exported?: Array<{
      clip_id: string;
      title: string;
      download_url: string;
      path: string;
    }>;
  } | null;
  cancel_requested: boolean;
  force_retranscribe: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetailResponse {
  project: ProjectModel;
  clips: ClipModel[];
  transcript: TranscriptData | null;
  caption_cues: CaptionCue[];
  latest_job: JobModel | null;
  ai_proposals: AIEditProposal[];
  assets: ProjectAssetModel[];
  asset_placements: AssetPlacementModel[];
}

export interface SettingsStatus {
  ffmpeg_available: boolean;
  ffmpeg_path: string | null;
  ffprobe_available: boolean;
  ollama_available: boolean;
  ollama_base_url: string;
  ollama_model: string;
  ollama_models: string[];
  gemini_configured: boolean;
  gemini_model: string;
  whisper_model: string;
  cuda_available: boolean;
  cuda_device_count: number;
}
