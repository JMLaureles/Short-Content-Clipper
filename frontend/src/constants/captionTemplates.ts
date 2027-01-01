export interface CaptionTemplateUI {
  id: string;
  name: string;
  description: string;
  fontFamily: string;
  fontSizePx: number; // Scaled for ~270-320px preview width (1080 -> ~0.28x)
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
    primaryColor: "#FFFFFF",
    highlightColor: "#60A5FA",
    outlineColor: "#000000",
    uppercase: false,
    wordsPerLine: 5,
    position: "bottom",
    bold: true,
    bgBox: true,
    bgColor: "rgba(11, 15, 25, 0.72)",
  },
  {
    id: "neon_punch",
    name: "Neon Punch",
    description: "Electric cyan high-contrast pop",
    fontFamily: 'Impact, "Arial Black", sans-serif',
    fontSizePx: 23,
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
