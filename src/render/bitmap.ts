import { type Canvas, createCanvas, ImageData } from "@napi-rs/canvas";
import sharp, { type Sharp } from "sharp";

export type Bitmap = { data: Buffer; width: number; height: number };

export function toSharp({ data, width, height }: Bitmap): Sharp {
  return sharp(data, { raw: { width, height, channels: 4 }, limitInputPixels: false });
}

export async function fromSharp(image: Sharp): Promise<Bitmap> {
  const { data, info } = await image.toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export function toCanvas({ data, width, height }: Bitmap): Canvas {
  const canvas = createCanvas(width, height);
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return canvas;
}

export function fromCanvas(canvas: Canvas): Bitmap {
  const { width, height } = canvas;
  return { data: Buffer.from(canvas.getContext("2d").getImageData(0, 0, width, height).data), width, height };
}

export function hasTransparency({ data }: Bitmap): boolean {
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! < 255) return true;
  }
  return false;
}

export function drawBehind(bitmap: Bitmap, color: string): Bitmap {
  const canvas = createCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  context.fillStyle = color;
  context.fillRect(0, 0, bitmap.width, bitmap.height);
  context.drawImage(toCanvas(bitmap), 0, 0);
  return fromCanvas(canvas);
}
