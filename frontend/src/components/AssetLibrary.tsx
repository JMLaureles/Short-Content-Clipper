import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileImage,
  FileVideo,
  Grid2X2,
  List,
  Music2,
  Plus,
  Search,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  ASSET_AUDIO_DRAG_TYPE,
  ASSET_DRAG_TYPE,
  ASSET_FOOTAGE_DRAG_TYPE,
  ASSET_IMAGE_DRAG_TYPE,
} from "../utils/assetDragDrop";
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

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AssetTypeIcon({ asset }: { asset: ProjectAssetModel }) {
  if (asset.asset_type === "image") return <FileImage className="h-5 w-5" />;
  if (asset.asset_type === "audio") return <Music2 className="h-5 w-5" />;
  return <FileVideo className="h-5 w-5" />;
}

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
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(assets[0]?.id ?? null);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [filter, setFilter] = useState<"all" | ProjectAssetModel["asset_type"]>("all");
  const [search, setSearch] = useState("");
  const [thumbnailFailures, setThumbnailFailures] = useState<Record<string, boolean>>({});
  const selectedAsset = assets.find((asset) => asset.id === selectedAssetId) ?? null;
  const visibleAssets = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return assets.filter((asset) =>
      (filter === "all" || asset.asset_type === filter) &&
      (!query || `${asset.filename} ${asset.description} ${asset.asset_type}`.toLocaleLowerCase().includes(query))
    );
  }, [assets, filter, search]);

  useEffect(() => {
    if (!selectedAssetId || !assets.some((asset) => asset.id === selectedAssetId)) {
      setSelectedAssetId(assets[0]?.id ?? null);
    }
  }, [assets, selectedAssetId]);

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
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search assets"
            aria-label="Search project assets"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 py-2 pl-8 pr-2 text-xs text-zinc-200 outline-none focus:border-violet-500"
          />
        </label>
        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-1">
            {(["all", "footage", "image", "audio"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setFilter(kind)}
                className={`rounded px-2 py-1 text-[10px] capitalize ${
                  filter === kind ? "bg-violet-500/20 text-violet-200" : "text-zinc-500 hover:bg-zinc-800"
                }`}
              >
                {kind}
              </button>
            ))}
          </div>
          <div className="flex rounded border border-zinc-800 p-0.5">
            <button
              type="button"
              onClick={() => setView("grid")}
              aria-label="Grid view"
              aria-pressed={view === "grid"}
              className={`rounded p-1 ${view === "grid" ? "bg-zinc-700 text-white" : "text-zinc-500"}`}
            >
              <Grid2X2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              aria-label="List view"
              aria-pressed={view === "list"}
              className={`rounded p-1 ${view === "list" ? "bg-zinc-700 text-white" : "text-zinc-500"}`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {assets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            No supplementary assets yet.
          </p>
        ) : visibleAssets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            No assets match this search.
          </p>
        ) : (
          <div
            className={`max-h-72 gap-2 overflow-y-auto pr-1 ${
              view === "grid" ? "grid grid-cols-2" : "flex flex-col"
            }`}
            data-testid="asset-browser"
          >
            {visibleAssets.map((asset) => (
              <button
                key={asset.id}
                type="button"
                draggable
                onClick={() => setSelectedAssetId(asset.id)}
                onDragStart={(event) => {
                  event.dataTransfer.setData(ASSET_DRAG_TYPE, asset.id);
                  const type =
                    asset.asset_type === "audio"
                      ? ASSET_AUDIO_DRAG_TYPE
                      : asset.asset_type === "image"
                        ? ASSET_IMAGE_DRAG_TYPE
                        : ASSET_FOOTAGE_DRAG_TYPE;
                  event.dataTransfer.setData(type, asset.id);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                title={`Drag ${asset.filename} to the canvas or timeline`}
                aria-pressed={selectedAssetId === asset.id}
                className={`min-w-0 overflow-hidden rounded-lg border bg-zinc-900/40 text-left hover:bg-zinc-900 ${
                  selectedAssetId === asset.id ? "border-violet-400 ring-1 ring-violet-400/40" : "border-zinc-800"
                } ${view === "grid" ? "p-2" : "flex items-center gap-2 p-2"}`}
              >
                <div className={`flex items-center justify-center overflow-hidden bg-zinc-950 text-zinc-500 ${
                  view === "grid" ? "mb-2 h-20 rounded" : "h-10 w-14 shrink-0 rounded"
                }`}>
                  {thumbnailFailures[asset.id] || asset.asset_type === "audio" ? (
                    <AssetTypeIcon asset={asset} />
                  ) : asset.asset_type === "image" ? (
                    <img
                      src={asset.asset_url}
                      alt=""
                      onError={() =>
                        setThumbnailFailures((current) => ({ ...current, [asset.id]: true }))
                      }
                      className="h-full w-full object-cover"
                    />
                  ) : asset.asset_type === "footage" ? (
                    <video
                      src={asset.asset_url}
                      preload="metadata"
                      muted
                      playsInline
                      onError={() =>
                        setThumbnailFailures((current) => ({ ...current, [asset.id]: true }))
                      }
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <AssetTypeIcon asset={asset} />
                  )}
                </div>
                <span className="block min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-medium text-zinc-200">{asset.filename}</span>
                  <span className="mt-0.5 block text-[9px] uppercase tracking-wide text-violet-300">
                    {asset.asset_type} · {asset.duration > 0 ? `${asset.duration.toFixed(1)}s` : "still image"}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {selectedAsset && (
        <section className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/30 p-3" aria-label="Selected asset details">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-xs font-semibold text-zinc-100">{selectedAsset.filename}</h3>
              <p className="mt-1 text-[10px] text-zinc-500">
                {selectedAsset.mime_type || selectedAsset.asset_type} · {formatBytes(selectedAsset.size_bytes)}
                {selectedAsset.width > 0 && selectedAsset.height > 0
                  ? ` · ${selectedAsset.width}×${selectedAsset.height}`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDeleteAsset(selectedAsset)}
              className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
              aria-label={`Delete ${selectedAsset.filename}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
          {thumbnailFailures[selectedAsset.id] ? (
            <div className="flex h-24 items-center justify-center rounded bg-black text-zinc-500">
              <AssetTypeIcon asset={selectedAsset} />
              <span className="ml-2 text-xs">Preview unavailable</span>
            </div>
          ) : selectedAsset.asset_type === "image" ? (
            <img
              src={selectedAsset.asset_url}
              alt={selectedAsset.filename}
              onError={() =>
                setThumbnailFailures((current) => ({ ...current, [selectedAsset.id]: true }))
              }
              className="max-h-40 w-full rounded object-contain bg-black"
            />
          ) : selectedAsset.asset_type === "footage" ? (
            <video
              src={selectedAsset.asset_url}
              controls
              preload="metadata"
              onError={() =>
                setThumbnailFailures((current) => ({ ...current, [selectedAsset.id]: true }))
              }
              className="max-h-40 w-full rounded bg-black"
            />
          ) : (
            <audio src={selectedAsset.asset_url} controls className="w-full" />
          )}
          <input
            value={descriptions[selectedAsset.id] ?? selectedAsset.description}
            onChange={(event) =>
              setDescriptions((current) => ({ ...current, [selectedAsset.id]: event.target.value }))
            }
            onBlur={() => {
              const description = descriptions[selectedAsset.id] ?? selectedAsset.description;
              if (description !== selectedAsset.description) onUpdateDescription(selectedAsset.id, description);
            }}
            maxLength={500}
            aria-label={`Description for ${selectedAsset.filename}`}
            placeholder="Describe this asset for AI context"
            className={fieldClass}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-zinc-500">Drag to place · AI sees metadata only</span>
            <button
              type="button"
              onClick={() => onPlace(selectedAsset)}
              disabled={duration <= currentTime}
              className="flex shrink-0 items-center gap-1 rounded bg-violet-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-violet-500 disabled:opacity-40"
              title={`Place ${selectedAsset.filename} at the current playhead`}
            >
              <Plus className="h-3 w-3" />
              Place
            </button>
          </div>
        </section>
      )}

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
