import { useRef, useState } from "react";
import { Plus, Trash2, UploadCloud } from "lucide-react";
import type { AssetPlacementModel, ProjectAssetModel } from "../types";

interface Props {
  assets: ProjectAssetModel[];
  placements: AssetPlacementModel[];
  currentTime: number;
  duration: number;
  busy: boolean;
  message: string | null;
  onUpload: (files: File[]) => void;
  onUpdateDescription: (assetId: string, description: string) => void;
  onDeleteAsset: (asset: ProjectAssetModel) => void;
  onPlace: (asset: ProjectAssetModel) => void;
  onUpdatePlacement: (
    placementId: string,
    patch: Partial<Pick<AssetPlacementModel, "start_time" | "end_time" | "asset_start_time" | "volume" | "canvas_x" | "canvas_y" | "canvas_width" | "canvas_height" | "opacity" | "enabled" | "track_id">>
  ) => void;
  onDeletePlacement: (placementId: string) => void;
}

const fieldClass =
  "w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200";

export function AssetLibrary({
  assets,
  placements,
  currentTime,
  duration,
  busy,
  message,
  onUpload,
  onUpdateDescription,
  onDeleteAsset,
  onPlace,
  onUpdatePlacement,
  onDeletePlacement,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [descriptions, setDescriptions] = useState<Record<string, string>>({});

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Project assets</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
            Upload supplementary media, then place it at the playhead. Asset content is not analyzed by the AI.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-[11px] text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
        >
          <UploadCloud className="h-3.5 w-3.5" />
          Upload
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,image/*,audio/*"
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            if (files.length) onUpload(files);
            event.target.value = "";
          }}
        />
      </div>

      {message && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {message}
        </p>
      )}

      <div className="space-y-2">
        {assets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            No supplementary assets yet.
          </p>
        ) : (
          assets.map((asset) => (
            <article key={asset.id} className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-zinc-200">{asset.filename}</p>
                  <p className="mt-0.5 text-[10px] uppercase tracking-wide text-violet-300">
                    {asset.asset_type} · {asset.duration > 0 ? `${asset.duration.toFixed(1)}s` : "still image"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteAsset(asset)}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
                  aria-label={`Delete ${asset.filename}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  value={descriptions[asset.id] ?? asset.description}
                  onChange={(event) =>
                    setDescriptions((current) => ({ ...current, [asset.id]: event.target.value }))
                  }
                  onBlur={() => {
                    const description = descriptions[asset.id] ?? asset.description;
                    if (description !== asset.description) onUpdateDescription(asset.id, description);
                  }}
                  maxLength={500}
                  aria-label={`Description for ${asset.filename}`}
                  className={`${fieldClass} min-w-0`}
                />
                <button
                  type="button"
                  onClick={() => onPlace(asset)}
                  disabled={duration <= currentTime}
                  className="flex shrink-0 items-center gap-1 rounded bg-violet-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-violet-500 disabled:opacity-40"
                  title={`Place ${asset.filename} at the current playhead`}
                >
                  <Plus className="h-3 w-3" />
                  Place
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      <div className="border-t border-zinc-800 pt-4">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
          Timeline placements
        </h3>
        {placements.length === 0 ? (
          <p className="text-xs text-zinc-500">Place an asset to add it to its typed timeline track.</p>
        ) : (
          <div className="space-y-3">
            {placements.map((placement) => (
              <article key={placement.id} className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-xs text-zinc-200">
                    {placement.asset_type}: {placement.filename}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeletePlacement(placement.id)}
                    className="text-zinc-500 hover:text-rose-300"
                    aria-label={`Remove placement of ${placement.filename}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[10px] text-zinc-500">
                    Track
                    <input
                      type="number"
                      step="1"
                      min="0"
                      defaultValue={placement.track_id ?? 0}
                      className={fieldClass}
                      onBlur={(event) => {
                        const value = Math.max(0, Math.floor(Number(event.target.value)));
                        if (Number.isFinite(value) && value !== (placement.track_id ?? 0)) {
                          onUpdatePlacement(placement.id, { track_id: value });
                        }
                      }}
                    />
                  </label>
                  {(["start_time", "end_time"] as const).map((field) => (
                    <label key={field} className="space-y-1 text-[10px] text-zinc-500">
                      {field === "start_time" ? "Timeline in" : "Timeline out"}
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max={duration}
                        defaultValue={placement[field]}
                        className={fieldClass}
                        onBlur={(event) => {
                          const value = Number(event.target.value);
                          if (Number.isFinite(value) && value !== placement[field]) {
                            onUpdatePlacement(placement.id, { [field]: value });
                          }
                        }}
                      />
                    </label>
                  ))}
                  {placement.asset_type === "audio" ? (
                    <label className="space-y-1 text-[10px] text-zinc-500">
                      Volume
                      <input
                        type="number"
                        min="0"
                        max="1"
                        step="0.1"
                        defaultValue={placement.volume}
                        className={fieldClass}
                        onBlur={(event) => {
                          const value = Number(event.target.value);
                          if (Number.isFinite(value) && value !== placement.volume) {
                            onUpdatePlacement(placement.id, { volume: value });
                          }
                        }}
                      />
                    </label>
                  ) : (
                    <>
                      {(
                        ["canvas_x", "canvas_y", "canvas_width", "canvas_height"] as const
                      ).map((field) => (
                        <label key={field} className="space-y-1 text-[10px] text-zinc-500">
                          {field.replace("canvas_", "").replace("_", " ")}
                          <input
                            type="number"
                            min="0"
                            max="1"
                            step="0.01"
                            defaultValue={placement[field]}
                            className={fieldClass}
                            onBlur={(event) => {
                              const value = Number(event.target.value);
                              if (Number.isFinite(value) && value !== placement[field]) {
                                onUpdatePlacement(placement.id, { [field]: value });
                              }
                            }}
                          />
                        </label>
                      ))}
                      <label className="space-y-1 text-[10px] text-zinc-500">
                        Opacity
                        <input
                          type="number"
                          min="0"
                          max="1"
                          step="0.05"
                          defaultValue={placement.opacity}
                          className={fieldClass}
                          onBlur={(event) => {
                            const value = Number(event.target.value);
                            if (Number.isFinite(value) && value !== placement.opacity) {
                              onUpdatePlacement(placement.id, { opacity: value });
                            }
                          }}
                        />
                      </label>
                    </>
                  )}
                  {placement.asset_type !== "image" && (
                    <label className="space-y-1 text-[10px] text-zinc-500">
                      Asset in
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        defaultValue={placement.asset_start_time}
                        className={fieldClass}
                        onBlur={(event) => {
                          const value = Number(event.target.value);
                          if (Number.isFinite(value) && value !== placement.asset_start_time) {
                            onUpdatePlacement(placement.id, { asset_start_time: value });
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
                <label className="mt-2 flex items-center gap-2 text-[10px] text-zinc-400">
                  <input
                    type="checkbox"
                    checked={placement.enabled}
                    onChange={(event) =>
                      onUpdatePlacement(placement.id, { enabled: event.target.checked })
                    }
                    className="accent-violet-500"
                  />
                  Enabled
                </label>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
