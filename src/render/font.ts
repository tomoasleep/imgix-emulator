import type { Params } from "../params.ts";

export type Font = { family: string; weight: number; style: "normal" | "italic" };

const weights: Record<string, number> = {
  thin: 100,
  ultralight: 200,
  light: 300,
  regular: 400,
  medium: 500,
  demibold: 600,
  semibold: 600,
  bold: 700,
  heavy: 800,
  black: 900,
};

const genericFamilies: Record<string, string[]> = {
  serif: ["Times New Roman", "Hiragino Mincho ProN", "Noto Serif", "Noto Serif CJK JP", "DejaVu Serif"],
  monospace: ["Menlo", "Courier New", "Noto Sans Mono", "DejaVu Sans Mono"],
  cursive: ["Apple Chancery", "Comic Sans MS"],
  fantasy: ["Papyrus", "Impact"],
};

const fallbackFamilies = [
  "Helvetica Neue",
  "Helvetica",
  "Arial",
  "Hiragino Sans",
  "Liberation Sans",
  "Noto Sans",
  "Noto Sans CJK JP",
  "Noto Sans JP",
  "Apple Color Emoji",
  "Noto Color Emoji",
];

export function parseFont(params: Params): Font {
  const [name, ...options] = (params["txt-font"] ?? "Helvetica Neue").split(",").map((part) => part.trim());
  const font: Font = { family: name!, weight: 400, style: "normal" };

  const suffix = name!.match(/^(.+?)[ -](?:W(\d)|(\w+))$/);
  if (suffix) {
    const weight = suffix[2] ? Number(suffix[2]) * 100 : weights[suffix[3]!.toLowerCase()];
    if (weight) {
      font.family = suffix[1]!;
      font.weight = weight;
    }
  }
  for (const option of options.map((value) => value.toLowerCase())) {
    if (option === "italic") font.style = "italic";
    font.weight = weights[option] ?? font.weight;
  }

  const weight = params["txt-weight"];
  if (weight) font.weight = weight === "bold" || Number(weight) >= 600 ? 700 : 400;
  if (params["txt-style"]) font.style = params["txt-style"] === "italic" ? "italic" : "normal";
  return font;
}

export function cssFont({ family, weight, style }: Font, size: number): string {
  const families = [...(genericFamilies[family] ?? [family]), ...fallbackFamilies];
  return `${style} ${weight} ${size}px ${families.map((name) => JSON.stringify(name)).join(", ")}, sans-serif`;
}
