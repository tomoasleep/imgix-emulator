import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";
import { HttpError } from "../errors.ts";
import { isFraction, type Params, parseLength, parseNumber } from "../params.ts";
import { type Bitmap, drawBehind, fromCanvas, fromSharp, toCanvas, toSharp } from "./bitmap.ts";
import { cssColor } from "./color.ts";
import { adjust, sharpen, stylize } from "./effects.ts";
import { encode, type Rendered } from "./encode.ts";
import { addPadding, applyMask, drawBorder, parseSides } from "./frame.ts";
import { drawBlends, drawMarks, type LoadBitmap } from "./layer.ts";
import { resize } from "./resize.ts";
import { drawTexts, typeset } from "./text.ts";

export type { Rendered };

export type RenderContext = {
  accept: string;
  loadLayer(reference: string): Promise<Buffer>;
};

const orientationAliases: Record<string, number> = { "0": 1, "90": 6, "180": 3, "270": 8 };

async function decode(input: Buffer, orient?: string): Promise<{ image: Bitmap; format: string }> {
  try {
    const { format } = await sharp(input).metadata();
    const orientation = orient && (orientationAliases[orient] ?? parseNumber(orient));
    if (!orientation) return { image: await fromSharp(sharp(input).autoOrient()), format };
    const oriented = await toSharp(await fromSharp(sharp(input))).withMetadata({ orientation }).tiff().toBuffer();
    return { image: await fromSharp(sharp(oriented).autoOrient()), format };
  } catch (error) {
    throw new HttpError(422, `Unsupported image: ${error}`);
  }
}

async function selectRect(image: Bitmap, rect: string | undefined): Promise<Bitmap> {
  if (!rect) return image;
  const [x, y, w, h] = rect.split(",");
  const length = (value: string | undefined, base: number) =>
    value === "full" ? base : (parseLength(value, { base, dpr: 1 }) ?? base);
  const width = Math.max(1, Math.min(image.width, Math.round(length(w, image.width))));
  const height = Math.max(1, Math.min(image.height, Math.round(length(h, image.height))));
  const keywords: Record<string, number> = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 };
  const position = (value: string | undefined, base: number, size: number) => {
    const offset = value! in keywords ? keywords[value!]! * (base - size) : (parseLength(value, { base, dpr: 1 }) ?? 0);
    return Math.round(Math.min(base - size, Math.max(0, offset)));
  };
  return fromSharp(
    toSharp(image).extract({
      left: position(x, image.width, width),
      top: position(y, image.height, height),
      width,
      height,
    }),
  );
}

function outputSize(image: Bitmap, params: Params, dpr: number): { width?: number; height?: number } {
  const dimension = (value: string | undefined, source: number) => {
    const number = parseNumber(value);
    if (!number || number < 0) return undefined;
    return isFraction(value!) || number === 1 ? number * source : number * dpr;
  };
  let width = dimension(params.w, image.width);
  let height = dimension(params.h, image.height);
  const fit = params.fit ?? "clip";

  const [arWidth, arHeight] = params.ar?.split(":").map(Number) ?? [];
  const ratio = arWidth && arHeight && ["crop", "fill", "fillmax"].includes(fit) ? arWidth / arHeight : undefined;
  if (ratio && !(width && height)) {
    if (!width && !height) {
      const wide = image.width / image.height > ratio;
      width = wide === (fit === "crop") ? image.height * ratio : image.width;
    }
    width ??= height! * ratio;
    height ??= width / ratio;
  }

  if (fit === "crop" && (width || height)) {
    const clamp = (value: number, axis: string) =>
      Math.max(
        parseLength(params[`min-${axis}`], { base: value, dpr }) ?? 0,
        Math.min(parseLength(params[`max-${axis}`], { base: value, dpr }) ?? Infinity, value),
      );
    width = clamp(width ?? (height! * image.width) / image.height, "w");
    height = clamp(height ?? (width * image.height) / image.width, "h");
  }
  return { width, height };
}

function rotate(image: Bitmap, degrees: number): Bitmap {
  if (degrees % 360 === 0) return image;
  const { width, height } = image;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const zoom = cos + sin * Math.max(width / height, height / width);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.translate(width / 2, height / 2);
  context.rotate(-radians);
  context.scale(zoom, zoom);
  context.drawImage(toCanvas(image), -width / 2, -height / 2);
  return fromCanvas(canvas);
}

async function flip(image: Bitmap, axis: string): Promise<Bitmap> {
  return fromSharp(toSharp(image).flip(axis.includes("v")).flop(axis.includes("h")));
}

async function decorate(input: Bitmap, params: Params, dpr: number, load: LoadBitmap): Promise<Bitmap> {
  let image = params.bg ? drawBehind(input, cssColor(params.bg)) : input;
  image = await drawBlends(image, params, dpr, load);
  image = await stylize(image, params);
  image = await drawMarks(image, params, dpr, load);
  image = drawTexts(image, params, dpr);
  image = drawBorder(image, params, dpr);
  return applyMask(image, params, dpr, load);
}

const parseDpr = (params: Params) => Math.min(5, parseNumber(params.dpr) || 1);

const layerLoader =
  (context: RenderContext): LoadBitmap =>
  async (reference) =>
    (await decode(await context.loadLayer(reference))).image;

export async function render(input: Buffer, params: Params, context: RenderContext): Promise<Rendered> {
  const dpr = parseDpr(params);
  const decoded = await decode(input, params.orient ?? params.or);
  let image = adjust(decoded.image, params);
  if (params.trim) image = await fromSharp(toSharp(image).trim());
  image = await selectRect(image, params.rect);

  const { width, height } = outputSize(image, params, dpr);
  const padding = parseSides(params, "pad", params.pad, (value, axis) => {
    const base = axis === "x" ? (width ?? image.width) : (height ?? image.height);
    return parseLength(value, { base, dpr }) ?? 0;
  });
  image = await resize(image, {
    width: width && Math.max(1, width - padding.left - padding.right),
    height: height && Math.max(1, height - padding.top - padding.bottom),
    fit: params.fit,
    crop: params.crop,
    focalPoint: {
      x: parseNumber(params["fp-x"]) ?? 0.5,
      y: parseNumber(params["fp-y"]) ?? 0.5,
      zoom: Math.max(1, parseNumber(params["fp-z"]) ?? 1),
    },
    fill: params.fill,
    fillColor: params["fill-color"] ? cssColor(params["fill-color"]) : undefined,
  });
  if (params.flip) image = await flip(image, params.flip);
  image = rotate(image, parseNumber(params.rot) ?? 0);
  image = await sharpen(image, params);
  image = await decorate(image, params, dpr, layerLoader(context));
  image = await addPadding(image, padding, params.bg);
  return encode(image, decoded.format, params, context.accept);
}

export async function renderText(params: Params, context: RenderContext): Promise<Rendered> {
  if (!params.txt) throw new HttpError(400, "~text requires the txt parameter");
  const dpr = parseDpr(params);
  const { txt: _, ...decorations } = params;
  const image = await decorate(typeset(params, dpr), decorations, dpr, layerLoader(context));
  return encode(image, "png", params, context.accept);
}
