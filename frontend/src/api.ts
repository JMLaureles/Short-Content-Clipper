import type {
  AIEditProposal,
  AIProvider,
  ClipMode,
  ClipModel,
  JobModel,
  ProjectDetailResponse,
  ProjectModel,
  SettingsStatus,
  SocialMetadata,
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
  }) =>
    request<{ project: ProjectModel; job: JobModel }>("/api/projects/youtube", {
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
    }
  ) =>
    request<{ project: ProjectModel; job: JobModel }>(`/api/projects/${projectId}/reanalyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  createClip: (
    projectId: string,
    payload: {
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

  updateClip: (clipId: string, payload: Partial<ClipModel>) =>
    request<ClipModel>(`/api/clips/${clipId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteClip: (clipId: string) =>
    request<{ deleted: boolean }>(`/api/clips/${clipId}`, { method: "DELETE" }),

  splitClip: (clipId: string, splitTime: number) =>
    request<{ left: ClipModel; right: ClipModel }>(`/api/clips/${clipId}/split`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ split_time: splitTime }),
    }),

  cleanFillers: (clipId: string) =>
    request<{ hide_word_ids: string[]; count: number }>(`/api/clips/${clipId}/clean-fillers`, {
      method: "POST",
    }),

  aiEditClip: (clipId: string, instruction: string, provider?: AIProvider, model?: string) =>
    request<AIEditProposal>(`/api/clips/${clipId}/ai-edit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction, provider, model }),
    }),

  generateSocialMeta: (clipId: string) =>
    request<SocialMetadata>(`/api/clips/${clipId}/social-meta`, {
      method: "POST",
    }),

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
