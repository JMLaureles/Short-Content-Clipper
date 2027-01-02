import { useRef, useState } from "react";
import { VideoPreview916 } from "../components/VideoPreview916";
import type { ClipModel, WordToken } from "../types";

const words: WordToken[] = [
  { id: 0, start: 1.0, end: 1.3, text: "caption" },
  { id: 1, start: 1.3, end: 1.65, text: "parity" },
  { id: 2, start: 1.65, end: 2.1, text: "fixture" },
];

const query = new URLSearchParams(window.location.search);
const outputWidth = Number(query.get("width")) || 540;
const outputHeight = Number(query.get("height")) || 960;
const templateId = query.get("template") || "hormozi_pop";
const sourceVideo =
  query.get("source") ??
  (outputWidth > outputHeight
    ? "/caption-parity-landscape.mp4"
    : "/caption-parity-source.mp4");

const clip: ClipModel = {
  id: "caption-parity",
  project_id: "caption-parity",
  layer_index: 0,
  title: "Caption parity fixture",
  hook_text: "",
  reason: "",
  score: 100,
  segments: [{ start: 0, end: 3 }],
  start_time: 0,
  end_time: 3,
  enabled: true,
  muted: false,
  crop_mode: "crop",
  crop_x: 0,
  caption_template_id: templateId,
  caption_overrides: {
    word_texts: {},
    hidden_word_ids: [],
    uppercase: null,
    words_per_line: null,
  },
  hook_enabled: false,
  hook_duration: 3,
  auto_trim_pauses: false,
  pause_threshold: 0.75,
  export_path: null,
  export_url: null,
  updated_at: "",
};
const clipIds = [clip.id];

export function CaptionParityFixture() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const exportImage = new URLSearchParams(window.location.search).get("export") ??
    "/caption-parity-export.png";
  const [imageError, setImageError] = useState(false);

  return (
    <main className="min-h-screen bg-zinc-950 p-4 text-zinc-100">
      <h1 className="mb-1 text-lg font-semibold">Caption renderer parity fixture</h1>
      <p className="mb-4 text-xs text-zinc-400">
        Preview and FFmpeg output use a gray {outputWidth}×{outputHeight} canvas, {templateId}, and the same fixed word cues.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <section>
          <h2 className="mb-2 text-sm text-cyan-300">Browser preview</h2>
          <div className="h-[calc(100vh-7rem)] min-h-[420px]">
            <VideoPreview916
              videoRef={videoRef}
              videoUrl={sourceVideo}
              clip={clip}
              clipIds={clipIds}
              words={words}
              outputWidth={outputWidth}
              outputHeight={outputHeight}
              captionsEnabled
              assetPlacements={[]}
              currentTime={1.4}
              isPlaying={false}
              muted
              onTogglePlay={() => {}}
              onToggleMute={() => {}}
              onRestartClip={() => {}}
              onTimeUpdate={() => {}}
              onLoadedMetadata={() => {}}
            />
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-sm text-amber-300">Exported FFmpeg frame</h2>
          {imageError ? (
            <p className="text-sm text-rose-300">
              Export frame not found. Generate it with the Phase 4 fixture command.
            </p>
          ) : (
            <img
              src={exportImage}
              alt="Exported FFmpeg caption frame"
              onError={() => setImageError(true)}
              className="mx-auto max-h-[calc(100vh-7rem)] w-auto max-w-full border border-zinc-700 object-contain"
            />
          )}
        </section>
      </div>
      <style>{`
        [data-testid="preview-safe-zone-guide"],
        [data-testid="preview-play-indicator"] {
          display: none !important;
        }
      `}</style>
    </main>
  );
}
