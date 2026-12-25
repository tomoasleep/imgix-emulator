import { createCanvas, type SKRSContext2D } from "@napi-rs/canvas";
import { layerIndexes, layerParams, type Params, parseLength, parseNumber } from "../params.ts";
import { type Bitmap, fromCanvas, toCanvas } from "./bitmap.ts";
import { cssColor } from "./color.ts";
import { cssFont, parseFont } from "./font.ts";
import { parseAlign } from "./layer.ts";

const DEFAULT_SIZE = "12";
const DEFAULT_PADDING = "10";
const DEFAULT_TEXT_WIDTH = 200;

const cjk = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\u3000-\\u303f\\uff00-\\uffef]";
const closing = "[、。，．！？）」』】〕》〉ー…・：；ぁぃぅぇぉっゃゅょァィゥェォッャュョ!?),.\\]]";
const tokenPattern = new RegExp(`\\s+|${cjk}${closing}*|(?:(?!${cjk})\\S)+`, "gu");

const graphemes = (text: string) => [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment);

type Typesetter = {
  size: number;
  lineHeight: number;
  width(text: string): number;
  draw(context: SKRSContext2D, text: string, x: number, top: number): void;
};

function createTypesetter(style: Params, size: number, dpr: number): Typesetter {
  const font = cssFont(parseFont(style), size);
  const em = (name: string) => parseLength(style[name], { base: size, dpr }) ?? 0;
  const tracking = `${em("txt-track")}px`;
  const lineHeight = size * 1.2 + em("txt-lead");
  const ruler = createCanvas(1, 1).getContext("2d");
  ruler.font = font;
  ruler.letterSpacing = tracking;
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = ruler.measureText("Hg");

  return {
    size,
    lineHeight,
    width: (text) => ruler.measureText(text).width,
    draw(context, text, x, top) {
      const baseline = top + (lineHeight - ascent - descent) / 2 + ascent;
      context.save();
      context.font = font;
      context.letterSpacing = tracking;
      context.globalAlpha = (parseNumber(style["txt-alpha"]) ?? 100) / 100;
      context.fillStyle = cssColor(style["txt-color"] ?? "000");
      const shadow = parseNumber(style["txt-shad"]) ?? 0;
      if (shadow > 0) {
        context.shadowColor = `rgba(0, 0, 0, ${Math.min(1, shadow / 10)})`;
        context.shadowBlur = size / 10;
        context.shadowOffsetX = size / 20;
        context.shadowOffsetY = size / 20;
      }
      context.fillText(text, x, baseline);
      const outline = em("txt-line");
      if (outline > 0) {
        context.shadowColor = "transparent";
        context.strokeStyle = cssColor(style["txt-line-color"] ?? "fff");
        context.lineWidth = outline;
        context.strokeText(text, x, baseline);
      }
      context.restore();
    },
  };
}

function wrap(text: string, setter: Typesetter, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    let line = "";
    const append = (piece: string) => {
      if (line && setter.width(line + piece.trimEnd()) > maxWidth) {
        lines.push(line.trimEnd());
        line = piece.trimStart();
      } else {
        line += piece;
      }
    };
    for (const token of paragraph.match(tokenPattern) ?? []) {
      if (setter.width(token) <= maxWidth) append(token);
      else graphemes(token).forEach(append);
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

function clip(text: string, setter: Typesetter, maxWidth: number, mode: string): string {
  if (setter.width(text) <= maxWidth) return text;
  const options = mode.split(",");
  const ellipsis = options.includes("ellipsis") ? "…" : "";
  const characters = graphemes(text);
  for (let kept = characters.length - 1; kept > 0; kept--) {
    const head = options.includes("start") ? 0 : options.includes("middle") ? Math.ceil(kept / 2) : kept;
    const candidate = [...characters.slice(0, head), ellipsis, ...characters.slice(characters.length - (kept - head))];
    const clipped = kept === head ? characters.slice(0, head).join("") + ellipsis : candidate.join("");
    if (setter.width(clipped) <= maxWidth) return clipped;
  }
  return "";
}

function layout(
  style: Params,
  size: number,
  dpr: number,
  maxWidth: number,
  maxHeight: number,
): { setter: Typesetter; lines: string[] } {
  const text = style.txt!;
  const setter = createTypesetter(style, size, dpr);
  const singleLine = text.replace(/\s*[\r\n]+\s*/g, " ");

  switch (style["txt-fit"]) {
    case "max": {
      const scale = Math.min(1, maxWidth / setter.width(singleLine), maxHeight / setter.lineHeight);
      return { setter: createTypesetter(style, size * scale, dpr), lines: [singleLine] };
    }
    case "wrap": {
      const lines = wrap(text, setter, maxWidth);
      const visible = Math.max(1, Math.floor(maxHeight / setter.lineHeight));
      if (lines.length > visible) {
        lines.length = visible;
        lines.push(clip(`${lines.pop()}…`, setter, maxWidth, "end,ellipsis"));
      }
      return { setter, lines };
    }
    case "wrapmax": {
      const lines = wrap(text, setter, maxWidth);
      const fits = lines.length * setter.lineHeight <= maxHeight || size <= 1;
      return fits ? { setter, lines } : layout(style, size * 0.95, dpr, maxWidth, maxHeight);
    }
    default:
      return { setter, lines: [clip(singleLine, setter, maxWidth, style["txt-clip"] ?? "end")] };
  }
}

export function drawTexts(image: Bitmap, params: Params, dpr: number): Bitmap {
  const indexes = layerIndexes(params, ["txt"]).filter((index) => params[index ? `txt[${index}]` : "txt"]);
  if (indexes.length === 0) return image;
  const canvas = toCanvas(image);
  const context = canvas.getContext("2d");

  for (const index of indexes) {
    const style = layerParams(params, "txt", index, { inherit: true });
    const horizontal = { base: image.width, dpr };
    const vertical = { base: image.height, dpr };
    const padding = style["txt-pad"] ?? DEFAULT_PADDING;
    const padX = parseLength(padding, horizontal) ?? 0;
    const padY = parseLength(padding, vertical) ?? 0;
    const x = parseLength(style["txt-x"], horizontal);
    const y = parseLength(style["txt-y"], vertical);
    const boxWidth = x === undefined ? image.width - 2 * padX : image.width - x;
    const boxHeight = y === undefined ? image.height - 2 * padY : image.height - y;
    const maxWidth = Math.min(boxWidth, parseLength(style["txt-width"] ?? style["txt-w"], horizontal) ?? boxWidth);
    const maxHeight = Math.min(boxHeight, parseLength(style["txt-h"], vertical) ?? boxHeight);
    const size = parseLength(style["txt-size"], vertical) || parseLength(DEFAULT_SIZE, vertical)!;

    const { setter, lines } = layout(style, size, dpr, maxWidth, maxHeight);
    const align = parseAlign(style["txt-align"], { x: 1, y: 1 });
    const widths = lines.map(setter.width);
    const blockWidth = Math.max(...widths);
    const blockHeight = lines.length * setter.lineHeight;
    const left = x ?? padX + (boxWidth - blockWidth) * align.x;
    const top = y ?? padY + (boxHeight - blockHeight) * align.y;
    lines.forEach((line, i) => {
      setter.draw(context, line, left + (blockWidth - widths[i]!) * align.x, top + i * setter.lineHeight);
    });
  }
  return fromCanvas(canvas);
}

export function typeset(params: Params, dpr: number): Bitmap {
  const width = Math.round((parseNumber(params.w) || DEFAULT_TEXT_WIDTH) * dpr);
  const requestedHeight = parseNumber(params.h);
  const padding = parseLength(params["txt-pad"] ?? DEFAULT_PADDING, { base: width, dpr }) ?? 0;
  const size = (parseNumber(params["txt-size"]) || Number(DEFAULT_SIZE)) * dpr;
  const setter = createTypesetter(params, size, dpr);
  const boxWidth = width - 2 * padding;
  const lines = wrap(params.txt!, setter, boxWidth);
  const height = requestedHeight ? requestedHeight * dpr : lines.length * setter.lineHeight + 2 * padding;

  const canvas = createCanvas(width, Math.ceil(height));
  const context = canvas.getContext("2d");
  const align = parseAlign(params["txt-align"], { x: 0, y: 0 });
  lines.forEach((line, i) => {
    setter.draw(context, line, padding + (boxWidth - setter.width(line)) * align.x, padding + i * setter.lineHeight);
  });
  return fromCanvas(canvas);
}
