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
  crop_mode: CropMode;
  crop_x: number;
  caption_template_id: string;
  caption_overrides: CaptionOverride;
  hook_enabled: boolean;
  hook_duration: number;
  auto_trim_pauses: boolean;
  pause_threshold: number;
  export_path: string | null;
  export_url: string | null;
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
  fps: number;
  status: string;
  prompt: string;
  provider: AIProvider;
  model: string;
  mode: ClipMode;
  min_duration: number;
  max_duration: number;
  max_clips: number;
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
    exported?: Array<{
      clip_id: string;
      title: string;
      download_url: string;
      path: string;
    }>;
  } | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetailResponse {
  project: ProjectModel;
  clips: ClipModel[];
  transcript: TranscriptData | null;
  latest_job: JobModel | null;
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
