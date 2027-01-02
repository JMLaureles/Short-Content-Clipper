import type {
  AnalysisMode,
  AIProvider,
  AssetPlacementModel,
  AIEditProposal,
  CaptionCue,
  ClipMode,
  ClipModel,
  JobModel,
  ProjectDetailResponse,
  ProjectAssetModel,
  ProjectModel,
  SettingsStatus,
  TranscriptionMode,
} from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      detail = body.detail || body.message || detail;
    } catch {
      const text = await res.text();
      if (text) detail = text;
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listProjects: () => request<ProjectModel[]>("/api/projects"),

  getProject: (id: string) => request<ProjectDetailResponse>(`/api/projects/${id}`),

  deleteProject: (id: string) =>
    request<{ deleted: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),

  restoreTimeline: (
    projectId: string,
    payload: {
      clips: ClipModel[];
      caption_cues: CaptionCue[];
      placements: AssetPlacementModel[];
    }
  ) =>
    request<{
      detail: ProjectDetailResponse;
      skipped_asset_placements: Array<{ id: string; asset_id: string; filename: string }>;
    }>(`/api/projects/${projectId}/timeline/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  uploadProject: (params: {
    file: File;
    title?: string;
    prompt: string;
    provider: AIProvider;
    model?: string;
    mode: ClipMode;
    min_duration: number;
    max_duration: number;
    max_clips: number;
    overlap_threshold: number;
    transcription_mode: TranscriptionMode;
    transcription_language?: string;
    captions_enabled: boolean;
    output_width: number;
    output_height: number;
    supplementalFiles?: File[];
  }) => {
    const form = new FormData();
    form.append("file", params.file);
    if (params.title) form.append("title", params.title);
    form.append("prompt", params.prompt);
    form.append("provider", params.provider);
    if (params.model) form.append("model", params.model);
    form.append("mode", params.mode);
    form.append("min_duration", String(params.min_duration));
    form.append("max_duration", String(params.max_duration));
    form.append("max_clips", String(params.max_clips));
    form.append("overlap_threshold", String(params.overlap_threshold));
    form.append("transcription_mode", params.transcription_mode);
    if (params.transcription_language) {
      form.append("transcription_language", params.transcription_language);
    }
    form.append("captions_enabled", String(params.captions_enabled));
    form.append("output_width", String(params.output_width));
    form.append("output_height", String(params.output_height));
    params.supplementalFiles?.forEach((asset) =>
      form.append("supplemental_files", asset)
    );
    return request<{ project: ProjectModel; job: JobModel }>("/api/projects/upload", {
      method: "POST",
      body: form,
    });
  },

  createYouTubeProject: (payload: {
    url: string;
    title?: string;
    prompt: string;
    provider: AIProvider;
    model?: string;
    mode: ClipMode;
    min_duration: number;
    max_duration: number;
    max_clips: number;
    overlap_threshold: number;
    transcription_mode: TranscriptionMode;
    transcription_language?: string;
    captions_enabled: boolean;
    output_width: number;
    output_height: number;
    supplementalFiles?: File[];
  }) =>
    payload.supplementalFiles?.length
      ? (() => {
          const form = new FormData();
          const { supplementalFiles, ...settings } = payload;
          form.append("payload_json", JSON.stringify(settings));
          supplementalFiles.forEach((asset) => form.append("supplemental_files", asset));
          return request<{ project: ProjectModel; job: JobModel }>(
            "/api/projects/youtube/with-assets",
            { method: "POST", body: form }
          );
        })()
      : request<{ project: ProjectModel; job: JobModel }>("/api/projects/youtube", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),

  reanalyzeProject: (
    projectId: string,
    payload: {
      prompt: string;
      provider: AIProvider;
      model?: string;
      mode: ClipMode;
      min_duration: number;
      max_duration: number;
      max_clips: number;
      overlap_threshold: number;
    }
  ) =>
    request<{ project: ProjectModel; job: JobModel }>(`/api/projects/${projectId}/reanalyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  applyProposal: (projectId: string, proposalId: string) =>
    request<{ proposal: AIEditProposal; clips: ClipModel[] }>(
      `/api/projects/${projectId}/proposals/${proposalId}/apply`,
      { method: "POST" }
    ),

  discardProposal: (projectId: string, proposalId: string) =>
    request<{ proposal: AIEditProposal; clips: ClipModel[] }>(
      `/api/projects/${projectId}/proposals/${proposalId}/discard`,
      { method: "POST" }
    ),

  undoProposal: (projectId: string, proposalId: string) =>
    request<{ proposal: AIEditProposal; clips: ClipModel[] }>(
      `/api/projects/${projectId}/proposals/${proposalId}/undo`,
      { method: "POST" }
    ),

  updateAnalysisSettings: (
    projectId: string,
    analysisMode: AnalysisMode,
    frameIntervalSeconds: number,
    frameMaxCount: number
  ) =>
    request<ProjectModel>(`/api/projects/${projectId}/analysis-settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        analysis_mode: analysisMode,
        frame_interval_seconds: frameIntervalSeconds,
        frame_max_count: frameMaxCount,
      }),
    }),

  updateOutputDimensions: (projectId: string, output_width: number, output_height: number) =>
    request<ProjectModel>(`/api/projects/${projectId}/output-dimensions`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ output_width, output_height }),
    }),
  updateCaptionVisibility: (projectId: string, captionsEnabled: boolean) =>
    request<ProjectModel>(`/api/projects/${projectId}/caption-visibility`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captions_enabled: captionsEnabled }),
    }),

  uploadProjectAssets: (projectId: string, files: File[]) => {
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    return request<ProjectAssetModel[]>(`/api/projects/${projectId}/assets`, {
      method: "POST",
      body: form,
    });
  },

  updateProjectAsset: (projectId: string, assetId: string, description: string) =>
    request<ProjectAssetModel>(`/api/projects/${projectId}/assets/${assetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ description }),
    }),

  deleteProjectAsset: (projectId: string, assetId: string) =>
    request<{ deleted: boolean }>(`/api/projects/${projectId}/assets/${assetId}`, {
      method: "DELETE",
    }),

  createAssetPlacement: (
    projectId: string,
    payload: Omit<AssetPlacementModel, "id" | "project_id" | "asset_type" | "filename" | "asset_url" | "created_at" | "updated_at" | "enabled">
  ) =>
    request<AssetPlacementModel>(`/api/projects/${projectId}/asset-placements`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  updateAssetPlacement: (
    projectId: string,
    placementId: string,
    payload: Partial<Pick<AssetPlacementModel, "start_time" | "end_time" | "asset_start_time" | "volume" | "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height" | "opacity" | "enabled" | "track_id" | "z_index">>
  ) =>
    request<AssetPlacementModel>(
      `/api/projects/${projectId}/asset-placements/${placementId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    ),

  deleteAssetPlacement: (projectId: string, placementId: string) =>
    request<{ deleted: boolean }>(
      `/api/projects/${projectId}/asset-placements/${placementId}`,
      { method: "DELETE" }
    ),

  updateCaptionCues: (projectId: string, cues: CaptionCue[]) =>
    request<CaptionCue[]>(`/api/projects/${projectId}/captions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cues: cues.map((cue) => ({ ...cue, id: cue.id !== null && cue.id >= 0 ? cue.id : null })),
      }),
    }),

  processProject: (
    projectId: string,
    payload: {
      transcription_mode?: TranscriptionMode;
      transcription_language?: string;
      captions_enabled?: boolean;
      force_retranscribe?: boolean;
    }
  ) =>
    request<{ project: ProjectModel; job: JobModel }>(`/api/projects/${projectId}/process`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  cancelJob: (jobId: string) =>
    request<JobModel>(`/api/jobs/${jobId}/cancel`, { method: "POST" }),

  createClip: (
    projectId: string,
    payload: {
      id?: string;
      layer_index?: number;
      title: string;
      start_time: number;
      end_time: number;
      hook_text?: string;
      caption_template_id?: string;
    }
  ) =>
    request<ClipModel>(`/api/projects/${projectId}/clips`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  splitClip: (clipId: string, split_time: number) =>
    request<{ left: ClipModel; right: ClipModel }>(`/api/clips/${clipId}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ split_time }),
    }),

  updateClip: (clipId: string, payload: Partial<ClipModel>) =>
    request<ClipModel>(`/api/clips/${clipId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteClip: (clipId: string) =>
    request<{ deleted: boolean }>(`/api/clips/${clipId}`, { method: "DELETE" }),

  exportClips: (projectId: string, clipIds?: string[]) =>
    request<{ job: JobModel }>(`/api/projects/${projectId}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clip_ids: clipIds ?? null }),
    }),

  openExportsFolder: () => {
    const desktop = (window as unknown as { desktopAPI?: { openExportsFolder?: () => Promise<string> } }).desktopAPI;
    if (desktop?.openExportsFolder) {
      return desktop.openExportsFolder().then((path) => ({ path }));
    }
    return request<{ path: string }>("/api/exports/open-folder", { method: "POST" });
  },

  getSettingsStatus: () => request<SettingsStatus>("/api/settings/status"),

  updateSettings: (payload: {
    ollama_base_url?: string;
    ollama_model?: string;
    gemini_api_key?: string;
    gemini_model?: string;
    whisper_model?: string;
  }) =>
    request<SettingsStatus>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
};

export function subscribeJobEvents(
  jobId: string,
  onUpdate: (job: JobModel) => void,
  onError?: (err: Error) => void
): () => void {
  const source = new EventSource(`/api/jobs/${jobId}/events`);
  source.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data) as JobModel;
      onUpdate(data);
      if (data.status === "completed" || data.status === "failed" || data.status === "cancelled") {
        source.close();
      }
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error("Invalid SSE payload"));
    }
  };
  source.onerror = () => {
    source.close();
    // Fallback single fetch to capture final status if connection closed cleanly
    fetch(`/api/jobs/${jobId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) onUpdate(data as JobModel);
      })
      .catch(() => {});
  };
  return () => source.close();
}
