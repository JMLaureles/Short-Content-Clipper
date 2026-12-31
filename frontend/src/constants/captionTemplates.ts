export interface CaptionTemplateUI {
  id: string;
  name: string;
  description: string;
  fontFamily: string;
  // Canonical ASS font size at 1080px short-side reference (matches backend captions.py 1:1)
  assFontSize: number;
  outlineWidth: number;
  shadow: number;
  cssMetricRatio: number;
  primaryColor: string;
  highlightColor: string;
  outlineColor: string;
  uppercase: boolean;
  wordsPerLine: number;
  defaultYPct: number;
  bold: boolean;
  bgBox?: boolean;
  bgColor?: string;
}

export const CAPTION_TEMPLATES: CaptionTemplateUI[] = [
  {
    id: "hormozi_pop",
    name: "Hormozi Pop",
    description: "Bold uppercase with yellow word pop",
    fontFamily: '"Arial Black", Impact, sans-serif',
    assFontSize: 88,
    outlineWidth: 7,
    shadow: 4,
    cssMetricRatio: 0.78,
    primaryColor: "#FFFFFF",
    highlightColor: "#FFE600",
    outlineColor: "#000000",
    uppercase: true,
    wordsPerLine: 3,
    defaultYPct: 78,
    bold: true,
  },
  {
    id: "karaoke_glow",
    name: "Karaoke Glow",
    description: "Emerald active word highlight",
    fontFamily: 'Arial, "Segoe UI", sans-serif',
    assFontSize: 80,
    outlineWidth: 6,
    shadow: 5,
    cssMetricRatio: 0.80,
    primaryColor: "#E5E7EB",
    highlightColor: "#34D399",
    outlineColor: "#0A0F1A",
    uppercase: true,
    wordsPerLine: 4,
    defaultYPct: 79,
    bold: true,
  },
  {
    id: "clean_minimal",
    name: "Clean Minimal",
    description: "Crisp white inside dark pill",
    fontFamily: '"Segoe UI", Inter, sans-serif',
    assFontSize: 64,
    outlineWidth: 2,
    shadow: 0,
    cssMetricRatio: 0.80,
    primaryColor: "#FFFFFF",
    highlightColor: "#60A5FA",
    outlineColor: "#000000",
    uppercase: false,
    wordsPerLine: 5,
    defaultYPct: 81,
    bold: true,
    bgBox: true,
    bgColor: "rgba(11, 15, 25, 0.53)",
  },
  {
    id: "neon_punch",
    name: "Neon Punch",
    description: "Electric cyan high-contrast pop",
    fontFamily: 'Impact, "Arial Black", sans-serif',
    assFontSize: 92,
    outlineWidth: 8,
    shadow: 6,
    cssMetricRatio: 0.82,
    primaryColor: "#FFFFFF",
    highlightColor: "#22D3EE",
    outlineColor: "#09090B",
    uppercase: true,
    wordsPerLine: 3,
    defaultYPct: 77,
    bold: true,
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Calm lower-third sentence case",
    fontFamily: "Georgia, serif",
    assFontSize: 62,
    outlineWidth: 4,
    shadow: 3,
    cssMetricRatio: 0.80,
    primaryColor: "#F8FAFC",
    highlightColor: "#FBBF24",
    outlineColor: "#0F172A",
    uppercase: false,
    wordsPerLine: 6,
    defaultYPct: 83,
    bold: false,
  },
  {
    id: "word_by_word",
    name: "Word-by-Word",
    description: "Single centered punchy word",
    fontFamily: '"Arial Black", Impact, sans-serif',
    assFontSize: 114,
    outlineWidth: 9,
    shadow: 5,
    cssMetricRatio: 0.78,
    primaryColor: "#FFFFFF",
    highlightColor: "#FF4D6D",
    outlineColor: "#000000",
    uppercase: true,
    wordsPerLine: 1,
    defaultYPct: 52,
    bold: true,
  },
];

export const ASPECT_PRESETS = [
  { id: "9:16", label: "9:16", subtitle: "Shorts / Reels", width: 1080, height: 1920 },
  { id: "4:5", label: "4:5", subtitle: "IG Feed", width: 1080, height: 1350 },
  { id: "1:1", label: "1:1", subtitle: "Square", width: 1080, height: 1080 },
  { id: "3:4", label: "3:4", subtitle: "Portrait", width: 1080, height: 1440 },
  { id: "16:9", label: "16:9", subtitle: "YouTube", width: 1920, height: 1080 },
] as const;

export function getCaptionTemplate(id: string): CaptionTemplateUI {
  return CAPTION_TEMPLATES.find((t) => t.id === id) ?? CAPTION_TEMPLATES[0];
}
