interface Props {
  width: number;
  height: number;
  onChange: (width: number, height: number) => void;
}

const PRESETS = [
  { label: "9:16 · Shorts / Reels", width: 1080, height: 1920 },
  { label: "1:1 · Square", width: 1080, height: 1080 },
  { label: "4:5 · Portrait", width: 1080, height: 1350 },
  { label: "16:9 · Landscape", width: 1920, height: 1080 },
];

export function getOutputDimensionError(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    return "Width and height must be whole numbers.";
  }
  if (width < 2 || height < 2 || width > 7680 || height > 7680) {
    return "Dimensions must be between 2 and 7680 pixels.";
  }
  if (width % 2 !== 0 || height % 2 !== 0) {
    return "Width and height must be even numbers.";
  }
  if (width * height > 33_177_600) {
    return "Output dimensions exceed the supported 8K pixel limit.";
  }
  return null;
}

export function OutputDimensionsControl({ width, height, onChange }: Props) {
  const preset = PRESETS.find((item) => item.width === width && item.height === height);
  const error = getOutputDimensionError(width, height);

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-zinc-200">Output canvas</label>
      <select
        aria-label="Output aspect preset"
        value={preset ? `${preset.width}x${preset.height}` : "custom"}
        onChange={(event) => {
          const selected = PRESETS.find(
            (item) => `${item.width}x${item.height}` === event.target.value
          );
          if (selected) onChange(selected.width, selected.height);
        }}
        className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-white"
      >
        {PRESETS.map((item) => (
          <option key={item.label} value={`${item.width}x${item.height}`}>
            {item.label} ({item.width}x{item.height})
          </option>
        ))}
        <option value="custom" disabled>
          Custom dimensions
        </option>
      </select>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-[11px] text-zinc-400">
          Width
          <input
            type="number"
            min={2}
            max={7680}
            step={2}
            value={Number.isFinite(width) ? width : ""}
            onChange={(event) => onChange(Number(event.target.value), height)}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-white"
          />
        </label>
        <label className="space-y-1 text-[11px] text-zinc-400">
          Height
          <input
            type="number"
            min={2}
            max={7680}
            step={2}
            value={Number.isFinite(height) ? height : ""}
            onChange={(event) => onChange(width, Number(event.target.value))}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-sm text-white"
          />
        </label>
      </div>
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
    </div>
  );
}
