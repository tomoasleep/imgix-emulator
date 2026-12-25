import type { Sharp } from "sharp";
import { type Params, parseNumber } from "../params.ts";
import { type Bitmap, hasTransparency, toSharp } from "./bitmap.ts";

export type Rendered = { body: Buffer; contentType: string };

type Encoder = { contentType: string; encode(image: Sharp, quality: number, params: Params): Sharp };

const jpeg = (progressive: boolean): Encoder => ({
  contentType: "image/jpeg",
  encode: (image, quality) => image.flatten({ background: "#fff" }).jpeg({ quality, progressive }),
});

const encoders: Record<string, Encoder> = {
  jpg: jpeg(false),
  jpeg: jpeg(false),
  pjpg: jpeg(true),
  png: { contentType: "image/png", encode: (image) => image.png() },
  png8: { contentType: "image/png", encode: (image) => image.png({ palette: true }) },
  png32: { contentType: "image/png", encode: (image) => image.png() },
  webp: {
    contentType: "image/webp",
    encode: (image, quality, { lossless }) =>
      image.webp({ quality, lossless: lossless === "1" || lossless === "true" }),
  },
  avif: { contentType: "image/avif", encode: (image, quality) => image.avif({ quality, effort: 2 }) },
  gif: { contentType: "image/gif", encode: (image) => image.gif() },
  tiff: { contentType: "image/tiff", encode: (image, quality) => image.tiff({ quality }) },
};

const sourceFormats: Record<string, string> = { heif: "avif" };

function selectFormat(image: Bitmap, sourceFormat: string, params: Params, auto: string[], accept: string): string {
  if (auto.includes("format")) {
    if (accept.includes("image/avif")) return "avif";
    if (accept.includes("image/webp")) return "webp";
  }
  if (params.fm && params.fm in encoders) return params.fm;
  if (auto.includes("compress")) return hasTransparency(image) ? "png" : "jpg";
  const format = sourceFormats[sourceFormat] ?? sourceFormat;
  return format in encoders ? format : "png";
}

export async function encode(
  image: Bitmap,
  sourceFormat: string,
  params: Params,
  accept: string,
): Promise<Rendered> {
  const auto = params.auto?.split(",") ?? [];
  const { contentType, encode } = encoders[selectFormat(image, sourceFormat, params, auto, accept)]!;
  const quality = parseNumber(params.q) ?? (auto.includes("compress") ? 45 : 75);
  const body = await encode(toSharp(image), Math.min(100, Math.max(1, Math.round(quality))), params).toBuffer();
  return { body, contentType };
}
