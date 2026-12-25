import { createCanvas } from "@napi-rs/canvas";

export type Rgba = { r: number; g: number; b: number; alpha: number };

export const TRANSPARENT = "#ffffff00";

export function cssColor(value: string): string {
  const hex = value.replace(/^#/, "");
  if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) return value;
  if (hex.length === 4) return `#${hex.slice(1)}${hex[0]}`;
  if (hex.length === 8) return `#${hex.slice(2)}${hex.slice(0, 2)}`;
  return `#${hex}`;
}

export function rgba(css: string): Rgba {
  const context = createCanvas(1, 1).getContext("2d");
  context.fillStyle = css;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return { r: r!, g: g!, b: b!, alpha: a! / 255 };
}
