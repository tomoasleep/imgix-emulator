import { createCanvas, type GlobalCompositeOperation } from "@napi-rs/canvas";
import { layerIndexes, layerParams, type Params, parseLength, parseNumber } from "../params.ts";
import { type Bitmap, fromCanvas, toCanvas } from "./bitmap.ts";
import { cssColor } from "./color.ts";
import { resize } from "./resize.ts";

export type LoadBitmap = (reference: string) => Promise<Bitmap>;

const blendModes: Record<string, GlobalCompositeOperation> = {
  normal: "source-over",
  darken: "darken",
  multiply: "multiply",
  burn: "color-burn",
  lighten: "lighten",
  screen: "screen",
  dodge: "color-dodge",
  overlay: "overlay",
  softlight: "soft-light",
  hardlight: "hard-light",
  difference: "difference",
  exclusion: "exclusion",
  color: "color",
  hue: "hue",
  saturation: "saturation",
  luminosity: "luminosity",
  "destination-out": "destination-out",
  "destination-in": "destination-in",
};

const horizontalPositions: Record<string, number> = { left: 0, center: 0.5, right: 1 };
const verticalPositions: Record<string, number> = { top: 0, middle: 0.5, bottom: 1 };

export function parseAlign(value: string | undefined, defaults: { x: number; y: number }): { x: number; y: number } {
  const align = { ...defaults };
  for (const keyword of value?.split(",") ?? []) {
    align.x = horizontalPositions[keyword.trim()] ?? align.x;
    align.y = verticalPositions[keyword.trim()] ?? align.y;
  }
  return align;
}

function parseAnchor(value: string | undefined): { x: number; y: number } {
  const [x, y] = (value ?? "").split(",").map(parseNumber);
  if (x !== undefined && y !== undefined) return { x, y };
  return parseAlign(value, value ? { x: 0.5, y: 0.5 } : { x: 0, y: 0 });
}

function composite(
  base: Bitmap,
  layer: Bitmap | string,
  { x = 0, y = 0, alpha, mode }: { x?: number; y?: number; alpha: number; mode: GlobalCompositeOperation },
): Bitmap {
  const overlay = createCanvas(base.width, base.height);
  const overlayContext = overlay.getContext("2d");
  overlayContext.globalAlpha = alpha;
  if (typeof layer === "string") {
    overlayContext.fillStyle = layer;
    overlayContext.fillRect(0, 0, base.width, base.height);
  } else {
    overlayContext.drawImage(toCanvas(layer), Math.round(x), Math.round(y));
  }

  const canvas = toCanvas(base);
  const context = canvas.getContext("2d");
  context.globalCompositeOperation = mode;
  context.drawImage(overlay, 0, 0);
  return fromCanvas(canvas);
}

function place(
  base: Bitmap,
  layer: Bitmap,
  style: Params,
  family: string,
  dpr: number,
  defaults: { x: number; y: number; pad: string },
): { x: number; y: number } {
  const align = parseAlign(style[`${family}-align`], defaults);
  const anchor = parseAnchor(style[`${family}-anchor`]);
  const pad = style[`${family}-pad`] ?? defaults.pad;
  const axis = (name: "x" | "y", baseSize: number, layerSize: number) => {
    const explicit = parseLength(style[`${family}-${name}`], { base: baseSize, dpr });
    if (explicit !== undefined) return explicit - layerSize * anchor[name];
    const padding = parseLength(pad, { base: baseSize, dpr }) ?? 0;
    return padding + (baseSize - layerSize - 2 * padding) * align[name];
  };
  return { x: axis("x", base.width, layer.width), y: axis("y", base.height, layer.height) };
}

function layerSize(value: string | undefined, base: number, dpr: number): number | undefined {
  const number = parseNumber(value);
  if (!number || number < 0) return undefined;
  return number <= 1 ? number * base : number * dpr;
}

const parseAlpha = (value: string | undefined) => Math.min(100, Math.max(0, parseNumber(value) ?? 100)) / 100;

export async function drawBlends(image: Bitmap, params: Params, dpr: number, load: LoadBitmap): Promise<Bitmap> {
  let result = image;
  for (const index of layerIndexes(params, ["blend", "blend-color"])) {
    const style = layerParams(params, "blend", index);
    const mode = blendModes[style["blend-mode"] ?? "overlay"] ?? "overlay";
    const alpha = parseAlpha(style["blend-alpha"]);
    if (style["blend-color"]) {
      result = composite(result, cssColor(style["blend-color"]), { alpha, mode });
      continue;
    }
    const source = await load(style.blend!);
    const layer = await resize(
      source,
      style["blend-size"] === "inherit"
        ? { width: image.width, height: image.height, fit: "crop", crop: params.crop }
        : {
            width: layerSize(style["blend-w"], image.width, dpr),
            height: layerSize(style["blend-h"], image.height, dpr),
            fit: style["blend-fit"],
            crop: style["blend-crop"],
          },
    );
    result = composite(result, layer, {
      ...place(image, layer, style, "blend", dpr, { x: 0.5, y: 0.5, pad: "0" }),
      alpha,
      mode,
    });
  }
  return result;
}

export async function drawMarks(image: Bitmap, params: Params, dpr: number, load: LoadBitmap): Promise<Bitmap> {
  let result = image;
  for (const index of layerIndexes(params, ["mark"])) {
    const style = layerParams(params, "mark", index);
    const source = await load((params["mark-base"] ?? "") + style.mark);
    const scale = parseNumber(style["mark-scale"]);
    const layer = await resize(source, {
      width: scale ? (image.width * scale) / 100 : layerSize(style["mark-w"], source.width, dpr),
      height: layerSize(style["mark-h"], source.height, dpr),
      fit: style["mark-fit"],
    });
    result = composite(result, layer, {
      ...place(image, layer, style, "mark", dpr, { x: 1, y: 1, pad: "5" }),
      alpha: parseAlpha(style["mark-alpha"]),
      mode: "source-over",
    });
  }
  return result;
}
