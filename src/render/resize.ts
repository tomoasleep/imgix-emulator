import sharp from "sharp";
import { type Bitmap, fromSharp, toSharp } from "./bitmap.ts";
import { rgba, TRANSPARENT } from "./color.ts";

export type ResizeOptions = {
  width?: number;
  height?: number;
  fit?: string;
  crop?: string;
  focalPoint?: { x: number; y: number; zoom: number };
  fill?: string;
  fillColor?: string;
};

const pixels = (value: number) => Math.max(1, Math.round(value));

function scaleTo(image: Bitmap, width: number, height: number): Promise<Bitmap> {
  if (pixels(width) === image.width && pixels(height) === image.height) return Promise.resolve(image);
  return fromSharp(toSharp(image).resize(pixels(width), pixels(height), { fit: "fill" }));
}

async function cropTo(image: Bitmap, width: number, height: number, options: ResizeOptions): Promise<Bitmap> {
  const modes = options.crop?.split(",") ?? [];
  const smart = modes.find((mode) => ["entropy", "edges", "auto"].includes(mode));
  if (smart) {
    const position = smart === "entropy" ? sharp.strategy.entropy : sharp.strategy.attention;
    return fromSharp(toSharp(image).resize(pixels(width), pixels(height), { fit: "cover", position }));
  }

  const focalPoint = modes.includes("focalpoint") ? options.focalPoint : undefined;
  const scale = Math.max(width / image.width, height / image.height) * (focalPoint?.zoom ?? 1);
  const scaled = await scaleTo(image, image.width * scale, image.height * scale);
  const [targetWidth, targetHeight] = [pixels(width), pixels(height)];
  const x = focalPoint?.x ?? (modes.includes("left") ? 0 : modes.includes("right") ? 1 : 0.5);
  const y = focalPoint?.y ?? (modes.includes("top") ? 0 : modes.includes("bottom") ? 1 : 0.5);
  const offset = (size: number, target: number, position: number) =>
    Math.min(size - target, Math.max(0, Math.round(size * position - target / 2)));
  return fromSharp(
    toSharp(scaled).extract({
      left: offset(scaled.width, targetWidth, x),
      top: offset(scaled.height, targetHeight, y),
      width: targetWidth,
      height: targetHeight,
    }),
  );
}

async function expandTo(
  image: Bitmap,
  width: number,
  height: number,
  source: Bitmap,
  options: ResizeOptions,
): Promise<Bitmap> {
  const horizontal = Math.max(0, pixels(width) - image.width);
  const vertical = Math.max(0, pixels(height) - image.height);
  const left = Math.floor(horizontal / 2);
  const top = Math.floor(vertical / 2);

  if (options.fill === "blur") {
    const backdrop = await cropTo(source, width, height, {});
    const blurred = await fromSharp(toSharp(backdrop).blur(20));
    return fromSharp(
      toSharp(blurred).composite([
        { input: image.data, raw: { width: image.width, height: image.height, channels: 4 }, left, top },
      ]),
    );
  }
  return fromSharp(
    toSharp(image).extend({
      left,
      right: horizontal - left,
      top,
      bottom: vertical - top,
      background: rgba(options.fillColor ?? TRANSPARENT),
      extendWith: options.fit === "clamp" ? "copy" : "background",
    }),
  );
}

export async function resize(image: Bitmap, options: ResizeOptions): Promise<Bitmap> {
  if (!options.width && !options.height) return image;
  const width = options.width ?? (image.width * options.height!) / image.height;
  const height = options.height ?? (image.height * options.width!) / image.width;
  const contain = Math.min(width / image.width, height / image.height);
  const scaled = (scale: number) => scaleTo(image, image.width * scale, image.height * scale);

  switch (options.fit) {
    case "crop":
    case "facearea":
      return cropTo(image, width, height, options);
    case "smart-crop":
      return cropTo(image, width, height, { ...options, crop: "auto" });
    case "min": {
      const shrink = Math.min(1, image.width / width, image.height / height);
      return cropTo(image, width * shrink, height * shrink, options);
    }
    case "scale":
      return scaleTo(image, width, height);
    case "max":
      return scaled(Math.min(1, contain));
    case "fill":
    case "clamp":
      return expandTo(await scaled(contain), width, height, image, options);
    case "fillmax":
      return expandTo(await scaled(Math.min(1, contain)), width, height, image, options);
    default:
      return scaled(contain);
  }
}
