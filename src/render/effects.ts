import { createCanvas } from "@napi-rs/canvas";
import { type Params, parseNumber } from "../params.ts";
import { type Bitmap, fromCanvas, fromSharp, toCanvas, toSharp } from "./bitmap.ts";
import { cssColor, rgba } from "./color.ts";

type Rgb = [number, number, number];

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const isEnabled = (value: string | undefined) => value === "1" || value === "true";

function mapPixels(image: Bitmap, transform: (color: Rgb) => Rgb): Bitmap {
  const data = Buffer.from(image.data);
  const clamped = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  for (let i = 0; i < data.length; i += 4) {
    const color = transform([data[i]!, data[i + 1]!, data[i + 2]!]);
    clamped.set(color, i);
  }
  return { ...image, data };
}

function rotateHue([r, g, b]: Rgb, degrees: number): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  if (chroma === 0) return [r, g, b];
  const sector = max === r ? (g - b) / chroma : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
  const hue = (sector + degrees / 60 + 12) % 6;
  const channel = (offset: number) => {
    const k = (hue + offset) % 6;
    return min + chroma * Math.max(0, Math.min(1, Math.abs(k - 3) - 1));
  };
  return [channel(0), channel(4), channel(2)];
}

export function adjust(image: Bitmap, params: Params): Bitmap {
  const value = (name: string) => parseNumber(params[name]) ?? 0;
  const [bri, con, exp, gam, sat, hue] = ["bri", "con", "exp", "gam", "sat", "hue"].map(value) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const invert = isEnabled(params.invert);
  if (!bri && !con && !exp && !gam && !sat && !hue && !invert) return image;

  const curve = (level: number) => {
    let next = level * 2 ** (exp / 50);
    next = 255 * (next / 255) ** (2 ** (-gam / 50));
    next = (next - 127.5) * (1 + con / 100) + 127.5;
    return next + (bri / 100) * 255;
  };
  return mapPixels(image, (color) => {
    let next = color.map(curve) as Rgb;
    const grey = luminance(next);
    next = next.map((level) => grey + (level - grey) * (1 + sat / 100)) as Rgb;
    if (hue) next = rotateHue(next, hue);
    return invert ? (next.map((level) => 255 - level) as Rgb) : next;
  });
}

export async function sharpen(image: Bitmap, params: Params): Promise<Bitmap> {
  const amount = parseNumber(params.sharp) ?? 0;
  return amount > 0 ? fromSharp(toSharp(image).sharpen({ sigma: 0.5 + amount / 50 })) : image;
}

export async function stylize(image: Bitmap, params: Params): Promise<Bitmap> {
  let result = image;
  const blur = parseNumber(params.blur) ?? 0;
  if (blur > 0) result = await fromSharp(toSharp(result).blur(Math.max(0.3, blur / 10)));

  const px = parseNumber(params.px) ?? 0;
  if (px > 1) {
    const columns = Math.ceil(image.width / px);
    const rows = Math.ceil(image.height / px);
    const small = await fromSharp(toSharp(result).resize(columns, rows, { fit: "fill" }));
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.imageSmoothingEnabled = false;
    context.drawImage(toCanvas(small), 0, 0, columns * px, rows * px);
    result = fromCanvas(canvas);
  }

  if (params.monochrome) {
    const tint = rgba(cssColor(params.monochrome));
    result = mapPixels(result, (color) => {
      const grey = luminance(color) / 255;
      return [tint.r, tint.g, tint.b].map(
        (level, i) => color[i]! * (1 - tint.alpha) + level * grey * tint.alpha,
      ) as Rgb;
    });
  }

  const sepia = (parseNumber(params.sepia) ?? 0) / 100;
  if (sepia > 0) {
    result = mapPixels(result, ([r, g, b]) => [
      r + sepia * (0.393 * r + 0.769 * g + 0.189 * b - r),
      g + sepia * (0.349 * r + 0.686 * g + 0.168 * b - g),
      b + sepia * (0.272 * r + 0.534 * g + 0.131 * b - b),
    ]);
  }
  return result;
}
