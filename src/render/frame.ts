import { createCanvas, Path2D } from "@napi-rs/canvas";
import { type Params, parseLength } from "../params.ts";
import { type Bitmap, drawBehind, fromCanvas, fromSharp, toCanvas, toSharp } from "./bitmap.ts";
import { cssColor, rgba, TRANSPARENT } from "./color.ts";
import type { LoadBitmap } from "./layer.ts";
import { resize } from "./resize.ts";

export type Sides = { top: number; right: number; bottom: number; left: number };

export function parseSides(params: Params, name: string, value: string | undefined, length: (value: string, axis: "x" | "y") => number): Sides {
  const side = (suffix: string, axis: "x" | "y") => {
    const own = params[`${name}-${suffix}`] ?? value;
    return own === undefined ? 0 : Math.max(0, Math.round(length(own, axis)));
  };
  return { top: side("top", "y"), right: side("right", "x"), bottom: side("bottom", "y"), left: side("left", "x") };
}

function parseRadii(value: string | undefined, length: (value: string) => number, fallback: number): number[] {
  if (!value) return [fallback];
  return value.split(",").map((radius) => Math.max(0, length(radius)));
}

export function drawBorder(image: Bitmap, params: Params, dpr: number): Bitmap {
  if (!params.border) return image;
  const { width, height } = image;
  const [size, color] = params.border.split(",");
  const length = (value: string) => parseLength(value, { base: Math.min(width, height), dpr }) ?? 0;
  const sides = parseSides(params, "border", size, length);

  const outer = new Path2D();
  outer.roundRect(0, 0, width, height, parseRadii(params["border-radius"], length, 0));
  const ring = new Path2D(outer);
  ring.roundRect(
    sides.left,
    sides.top,
    width - sides.left - sides.right,
    height - sides.top - sides.bottom,
    parseRadii(params["border-radius-inner"], length, 0),
  );

  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.clip(outer);
  context.drawImage(toCanvas(image), 0, 0);
  context.fillStyle = color ? cssColor(color) : TRANSPARENT;
  context.fill(ring, "evenodd");
  return fromCanvas(canvas);
}

export async function applyMask(image: Bitmap, params: Params, dpr: number, load: LoadBitmap): Promise<Bitmap> {
  if (!params.mask) return image;
  const { width, height } = image;
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  if (params.mask === "ellipse") {
    context.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
    context.fill();
  } else if (params.mask === "corners") {
    const shorter = Math.min(width, height);
    const radii = parseRadii(
      params["corner-radius"],
      (value) => parseLength(value, { base: shorter, dpr }) ?? 0,
      shorter * 0.2,
    );
    context.roundRect(0, 0, width, height, radii);
    context.fill();
  } else {
    context.drawImage(toCanvas(await resize(await load(params.mask), { width, height, fit: "scale" })), 0, 0);
  }
  context.globalCompositeOperation = "source-in";
  context.drawImage(toCanvas(image), 0, 0);
  const masked = fromCanvas(canvas);
  return params["mask-bg"] ? drawBehind(masked, cssColor(params["mask-bg"])) : masked;
}

export async function addPadding(image: Bitmap, sides: Sides, bg: string | undefined): Promise<Bitmap> {
  if (!Object.values(sides).some((side) => side > 0)) return image;
  return fromSharp(toSharp(image).extend({ ...sides, background: rgba(bg ? cssColor(bg) : TRANSPARENT) }));
}
