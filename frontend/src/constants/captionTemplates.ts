export interface CaptionTemplateUI {
  id: string;
  name: string;
  description: string;
  fontFamily: string;
  fontSizePx: number;
  outputFontSize: number;
  outputOutlineWidth: number;
  outputShadow: number;
  outputMarginV: number;
  popScale: number;
  // Measured CSS-to-libass baseline correction, in percentage points.
  previewBottomOffsetPercent: number;
  primaryColor: string;
  highlightColor: string;
  outlineColor: string;
  uppercase: boolean;
  wordsPerLine: number;
  position: "bottom" | "center";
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
    fontSizePx: 22,
    outputFontSize: 84,
    outputOutlineWidth: 7,
    outputShadow: 4,
    outputMarginV: 430,
    popScale: 116,
    previewBottomOffsetPercent: -1.6,
    primaryColor: "#FFFFFF",
    highlightColor: "#FFE600",
    outlineColor: "#000000",
    uppercase: true,
    wordsPerLine: 3,
    position: "bottom",
    bold: true,
  },
  {
    id: "karaoke_glow",
    name: "Karaoke Glow",
    description: "Emerald active word highlight",
    fontFamily: 'Arial, "Segoe UI", sans-serif',
    fontSizePx: 20,
    outputFontSize: 76,
    outputOutlineWidth: 6,
    outputShadow: 5,
    outputMarginV: 400,
    popScale: 110,
    previewBottomOffsetPercent: -1.6,
    primaryColor: "#E5E7EB",
    highlightColor: "#34D399",
    outlineColor: "#0A0F1A",
    uppercase: true,
    wordsPerLine: 4,
    position: "bottom",
    bold: true,
  },
  {
    id: "clean_minimal",
    name: "Clean Minimal",
    description: "Crisp white inside dark pill",
    fontFamily: '"Segoe UI", Inter, sans-serif',
    fontSizePx: 16,
    outputFontSize: 62,
    outputOutlineWidth: 2,
    outputShadow: 0,
    outputMarginV: 360,
    popScale: 104,
    previewBottomOffsetPercent: -1.8,
    primaryColor: "#FFFFFF",
    highlightColor: "#60A5FA",
    outlineColor: "#000000",
    uppercase: false,
    wordsPerLine: 5,
    position: "bottom",
    bold: true,
    bgBox: true,
    bgColor: "rgba(11, 15, 25, 0.53)",
  },
  {
    id: "neon_punch",
    name: "Neon Punch",
    description: "Electric cyan high-contrast pop",
    fontFamily: 'Impact, "Arial Black", sans-serif',
    fontSizePx: 23,
    outputFontSize: 86,
    outputOutlineWidth: 8,
    outputShadow: 6,
    outputMarginV: 440,
    popScale: 118,
    previewBottomOffsetPercent: -1.6,
    primaryColor: "#FFFFFF",
    highlightColor: "#22D3EE",
    outlineColor: "#09090B",
    uppercase: true,
    wordsPerLine: 3,
    position: "bottom",
    bold: true,
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Calm lower-third sentence case",
    fontFamily: 'Georgia, serif',
    fontSizePx: 16,
    outputFontSize: 60,
    outputOutlineWidth: 4,
    outputShadow: 3,
    outputMarginV: 320,
    popScale: 103,
    previewBottomOffsetPercent: -1.6,
    primaryColor: "#F8FAFC",
    highlightColor: "#FBBF24",
    outlineColor: "#0F172A",
    uppercase: false,
    wordsPerLine: 6,
    position: "bottom",
    bold: false,
  },
  {
    id: "word_by_word",
    name: "Word-by-Word",
    description: "Single centered punchy word",
    fontFamily: '"Arial Black", Impact, sans-serif',
    fontSizePx: 28,
    outputFontSize: 108,
    outputOutlineWidth: 9,
    outputShadow: 5,
    outputMarginV: 0,
    popScale: 118,
    previewBottomOffsetPercent: 0,
    primaryColor: "#FFFFFF",
    highlightColor: "#FF4D6D",
    outlineColor: "#000000",
    uppercase: true,
    wordsPerLine: 1,
    position: "center",
    bold: true,
  },
];

export function getCaptionTemplate(id: string): CaptionTemplateUI {
  return CAPTION_TEMPLATES.find((t) => t.id === id) ?? CAPTION_TEMPLATES[0];
}
