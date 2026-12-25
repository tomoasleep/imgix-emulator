import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { render, renderText } from "../src/render/index.ts";
import { pixels, solid } from "./helpers.ts";

const noLayers = () => Promise.reject(new Error("no layers"));
const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const WHITE = [255, 255, 255, 255];
const CLEAR = 0;

async function renderPng(input: Buffer, params: Record<string, string>, loadLayer: (ref: string) => Promise<Buffer> = noLayers) {
  const { body } = await render(input, { fm: "png", ...params }, { accept: "", loadLayer });
  return pixels(body);
}

const size = ({ width, height }: { width: number; height: number }) => [width, height];

async function halves(width = 200, height = 100) {
  return sharp(await solid(width, height, "red"))
    .composite([{ input: await solid(width / 2, height, "blue"), left: width / 2, top: 0 }])
    .png()
    .toBuffer();
}

describe("size", () => {
  it.each([
    [{ w: "100" }, [100, 67]],
    [{ h: "100" }, [150, 100]],
    [{ w: "0.5" }, [150, 100]],
    [{ w: "1.0" }, [300, 200]],
    [{ w: "100", dpr: "2" }, [200, 133]],
    [{ w: "100", h: "100" }, [100, 67]],
    [{ w: "600" }, [600, 400]],
    [{ w: "500", h: "300", fit: "max" }, [300, 200]],
    [{ w: "200", h: "400", fit: "max" }, [200, 133]],
    [{ w: "100", h: "100", fit: "crop" }, [100, 100]],
    [{ w: "500", h: "200", fit: "min" }, [300, 120]],
    [{ w: "50", h: "150", fit: "scale" }, [50, 150]],
    [{ w: "400", h: "400", fit: "fill" }, [400, 400]],
    [{ w: "400", h: "400", fit: "fillmax" }, [400, 400]],
    [{ w: "400", h: "400", fit: "clamp" }, [400, 400]],
    [{ w: "100", ar: "2:1", fit: "crop" }, [100, 50]],
    [{ ar: "1:1", fit: "crop" }, [200, 200]],
    [{ ar: "1:1", fit: "fillmax" }, [300, 300]],
    [{ w: "100", ar: "2:1" }, [100, 67]],
    [{ h: "200", "max-w": "120", fit: "crop" }, [120, 200]],
    [{ w: "100", "min-h": "150", fit: "crop" }, [100, 150]],
    [{ rect: "10,10,50,40" }, [50, 40]],
    [{ rect: "center,middle,0.5,full" }, [150, 200]],
    [{ pad: "10" }, [320, 220]],
    [{ w: "100", h: "100", fit: "crop", pad: "10" }, [100, 100]],
    [{ orient: "90" }, [200, 300]],
    [{ rot: "90", w: "300" }, [300, 200]],
    [{ w: "abc", ixlib: "rb-4.1.1", unknown: "1" }, [300, 200]],
  ] as [Record<string, string>, number[]][])("renders 300x200 with %j as %j", async (params, expected) => {
    expect(size(await renderPng(await solid(300, 200, "red"), params))).toEqual(expected);
  });

  it("applies the Exif orientation of the source", async () => {
    const input = await sharp(await solid(30, 20, "red")).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect(size(await renderPng(input, { w: "20" }))).toEqual([20, 30]);
  });
});

describe("crop", () => {
  it.each([
    ["left", RED],
    ["right", BLUE],
    ["faces,right", BLUE],
  ])("crop=%s", async (crop, expected) => {
    const image = await renderPng(await halves(), { w: "50", h: "100", fit: "crop", crop });
    expect(image.at(25, 50)).toEqual(expected);
  });

  it("crops around the focal point", async () => {
    const image = await renderPng(await halves(), { w: "50", h: "100", fit: "crop", crop: "focalpoint", "fp-x": "1" });
    expect(image.at(0, 50)).toEqual(BLUE);
  });
});

describe("fill and background", () => {
  it("fills the excess space with fill-color", async () => {
    const image = await renderPng(await solid(100, 50, "red"), {
      w: "100",
      h: "100",
      fit: "fill",
      fill: "solid",
      "fill-color": "00f",
    });
    expect(image.at(50, 5)).toEqual(BLUE);
    expect(image.at(50, 50)).toEqual(RED);
  });

  it("leaves the excess space transparent by default", async () => {
    const image = await renderPng(await solid(100, 50, "red"), { w: "100", h: "100", fit: "fill" });
    expect(image.at(50, 5)[3]).toBe(CLEAR);
  });

  it("puts bg behind transparent areas and padding", async () => {
    const image = await renderPng(await solid(20, 20, "transparent"), { bg: "00f", pad: "5" });
    expect(image.at(1, 1)).toEqual(BLUE);
    expect(image.at(15, 15)).toEqual(BLUE);
  });

  it("reads 8-digit hex colors as AARRGGBB", async () => {
    const image = await renderPng(await solid(20, 20, "transparent"), { bg: "80ff0000" });
    expect(image.at(5, 5)).toEqual([255, 0, 0, 128]);
  });
});

describe("rotation", () => {
  it("flips horizontally", async () => {
    expect((await renderPng(await halves(), { flip: "h" })).at(10, 50)).toEqual(BLUE);
  });

  it("rotates counter-clockwise inside the frame", async () => {
    const image = await renderPng(await halves(), { rot: "180" });
    expect(size(image)).toEqual([200, 100]);
    expect(image.at(10, 50)).toEqual(BLUE);
  });
});

describe("adjustments and effects", () => {
  it.each([
    [{ invert: "true" }, [0, 255, 255, 255]],
    [{ sat: "-100" }, [54, 54, 54, 255]],
    [{ hue: "120" }, [0, 255, 0, 255]],
    [{ bri: "-100" }, [0, 0, 0, 255]],
  ] as [Record<string, string>, number[]][])("%j changes red to %j", async (params, expected) => {
    expect((await renderPng(await solid(10, 10, "red"), params)).at(5, 5)).toEqual(expected);
  });

  it.each([{ blur: "100" }, { px: "20" }, { monochrome: "80ff0000" }, { sepia: "80" }, { con: "50" }, { exp: "20" }, { gam: "50" }] as Record<string, string>[])(
    "%j changes the image and keeps its size",
    async (params) => {
      const input = await sharp(await solid(110, 50, "#336699"))
        .composite([{ input: await solid(55, 50, "#cc8844"), left: 55, top: 0 }])
        .png()
        .toBuffer();
      const before = await renderPng(input, {});
      const after = await renderPng(input, params);
      expect(size(after)).toEqual([110, 50]);
      expect(after.at(54, 25)).not.toEqual(before.at(54, 25));
    },
  );
});

describe("mark", () => {
  const mark = (params: Record<string, string>) =>
    solid(100, 100, "red").then((base) => renderPng(base, { mark: "/m.png", ...params }, () => solid(20, 10, "blue")));

  it("is placed at the bottom right with 5px padding", async () => {
    const image = await mark({});
    expect(image.at(75, 85)).toEqual(BLUE);
    expect(image.at(94, 94)).toEqual(BLUE);
    expect(image.at(95, 95)).toEqual(RED);
    expect(image.at(74, 90)).toEqual(RED);
  });

  it("is placed by mark-x and mark-y", async () => {
    const image = await mark({ "mark-x": "0", "mark-y": "0.5" });
    expect(image.at(0, 50)).toEqual(BLUE);
    expect(image.at(0, 49)).toEqual(RED);
  });

  it("is resized by mark-w and aligned by mark-align", async () => {
    const image = await mark({ "mark-w": "40", "mark-align": "top,left", "mark-pad": "0" });
    expect(image.at(39, 19)).toEqual(BLUE);
    expect(image.at(40, 19)).toEqual(RED);
  });

  it("is faded by mark-alpha", async () => {
    const [red, , blue] = (await mark({ "mark-alpha": "50" })).at(80, 90) as [number, number, number];
    expect(red).toBeCloseTo(127, -1);
    expect(blue).toBeCloseTo(127, -1);
  });

  it("draws indexed layers", async () => {
    const base = await solid(100, 100, "red");
    const image = await renderPng(
      base,
      { mark: "/a.png", "mark[1]": "/b.png", "mark-align[1]": "top,left" },
      (ref) => solid(20, 20, ref === "/a.png" ? "blue" : "white"),
    );
    expect(image.at(90, 90)).toEqual(BLUE);
    expect(image.at(10, 10)).toEqual(WHITE);
  });

  it("joins mark-base", async () => {
    const refs: string[] = [];
    await renderPng(await solid(50, 50, "red"), { mark: "a.png", "mark-base": "https://example.com/" }, async (ref) => {
      refs.push(ref);
      return solid(5, 5, "blue");
    });
    expect(refs).toEqual(["https://example.com/a.png"]);
  });
});

describe("blend", () => {
  it("superimposes at the center in normal mode", async () => {
    const image = await renderPng(
      await solid(100, 100, "red"),
      { blend: "/b.png", "blend-mode": "normal" },
      () => solid(20, 20, "blue"),
    );
    expect(image.at(50, 50)).toEqual(BLUE);
    expect(image.at(30, 50)).toEqual(RED);
  });

  it("uses overlay by default", async () => {
    const image = await renderPng(await solid(100, 100, "red"), { blend: "/b.png" }, () => solid(20, 20, "blue"));
    expect(image.at(50, 50)).toEqual(RED);
  });

  it("crops the layer to blend-w and blend-h", async () => {
    const image = await renderPng(
      await solid(100, 100, "white"),
      {
        blend: "/b.png",
        "blend-mode": "normal",
        "blend-x": "0",
        "blend-y": "0",
        "blend-w": "50",
        "blend-h": "50",
        "blend-fit": "crop",
        "blend-crop": "right",
      },
      () => halves(100, 50),
    );
    expect(image.at(0, 0)).toEqual(BLUE);
    expect(image.at(50, 50)).toEqual(WHITE);
  });

  it("blends a color over the whole image", async () => {
    const image = await renderPng(await solid(10, 10, "white"), { "blend-color": "00f", "blend-mode": "multiply" });
    expect(image.at(5, 5)).toEqual(BLUE);
  });

  it("keeps only the area covered by the layer with destination-in", async () => {
    const image = await renderPng(
      await solid(100, 100, "red"),
      { blend: "/b.png", "blend-mode": "destination-in" },
      () => solid(20, 20, "blue"),
    );
    expect(image.at(50, 50)).toEqual(RED);
    expect(image.at(5, 5)[3]).toBe(CLEAR);
  });
});

describe("mask and border", () => {
  it("masks to an ellipse with transparent corners", async () => {
    const image = await renderPng(await solid(100, 100, "red"), { mask: "ellipse", bg: "fff" });
    expect(image.at(50, 50)).toEqual(RED);
    expect(image.at(2, 2)[3]).toBe(CLEAR);
  });

  it("rounds the corners given by corner-radius", async () => {
    const image = await renderPng(await solid(100, 100, "red"), {
      mask: "corners",
      "corner-radius": "40,0,0,0",
      "mask-bg": "00f",
    });
    expect(image.at(2, 2)).toEqual(BLUE);
    expect(image.at(97, 2)).toEqual(RED);
  });

  it("uses the alpha of a mask image", async () => {
    const image = await renderPng(await solid(100, 100, "red"), { mask: "/m.png" }, () => solid(10, 10, "transparent"));
    expect(image.at(50, 50)[3]).toBe(CLEAR);
  });

  it("draws the border over the image", async () => {
    const image = await renderPng(await solid(100, 100, "red"), { border: "10,0000ff" });
    expect(size(image)).toEqual([100, 100]);
    expect(image.at(9, 50)).toEqual(BLUE);
    expect(image.at(10, 50)).toEqual(RED);
  });
});

async function inkBox(image: Awaited<ReturnType<typeof pixels>>, background: number[]) {
  let [left, top, right, bottom] = [Infinity, Infinity, -1, -1];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.at(x, y).join() === background.join()) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { left, top, right, bottom, width: right - left + 1, height: bottom - top + 1 };
}

describe("txt", () => {
  const text = async (params: Record<string, string>) =>
    inkBox(await renderPng(await solid(300, 200, "white"), { "txt-size": "20", ...params }), WHITE);

  it("is placed at the bottom right by default", async () => {
    const box = await text({ txt: "HHH" });
    expect(box.right).toBeGreaterThan(280);
    expect(box.right).toBeLessThan(290);
    expect(box.top).toBeGreaterThan(160);
  });

  it("is placed by txt-align", async () => {
    const box = await text({ txt: "HHH", "txt-align": "top,left" });
    expect(box.left).toBeGreaterThanOrEqual(10);
    expect(box.left).toBeLessThan(15);
    expect(box.top).toBeLessThan(20);
  });

  it("is placed by txt-x and txt-y", async () => {
    const box = await text({ txt: "HHH", "txt-x": "100", "txt-y": "50" });
    expect(box.left).toBeGreaterThanOrEqual(100);
    expect(box.left).toBeLessThan(105);
    expect(box.top).toBeGreaterThanOrEqual(50);
    expect(box.bottom).toBeLessThan(75);
  });

  it("clips a single line to txt-width", async () => {
    expect((await text({ txt: "H".repeat(100), "txt-width": "100" })).width).toBeLessThanOrEqual(100);
  });

  it("scales a single line down with txt-fit=max", async () => {
    const box = await text({ txt: "H".repeat(100), "txt-fit": "max" });
    expect(box.width).toBeGreaterThan(200);
    expect(box.width).toBeLessThanOrEqual(280);
  });

  it("wraps Japanese text with txt-fit=wrap", async () => {
    const box = await text({ txt: "日本語の長い文章を折り返して表示します", "txt-fit": "wrap", "txt-width": "100" });
    expect(box.width).toBeLessThanOrEqual(100);
    expect(box.height).toBeGreaterThan(60);
  });

  it("shrinks wrapped text to txt-h with txt-fit=wrapmax", async () => {
    const box = await text({ txt: "H ".repeat(60), "txt-fit": "wrapmax", "txt-width": "100", "txt-h": "50" });
    expect(box.height).toBeLessThanOrEqual(50);
  });
});

describe("~text", () => {
  const renderTextPng = async (params: Record<string, string>) =>
    pixels((await renderText(params, { accept: "", loadLayer: noLayers })).body);

  it("is 200px wide and grows with the text", async () => {
    const short = await renderTextPng({ txt: "a" });
    const long = await renderTextPng({ txt: "a ".repeat(200) });
    expect(short.width).toBe(200);
    expect(long.width).toBe(200);
    expect(long.height).toBeGreaterThan(short.height * 2);
    expect(short.at(0, 0)[3]).toBe(CLEAR);
  });

  it("uses w, h and bg", async () => {
    const image = await renderTextPng({ txt: "a", w: "300", h: "80", bg: "00f" });
    expect(size(image)).toEqual([300, 80]);
    expect(image.at(299, 79)).toEqual(BLUE);
  });

  it("starts at the top left", async () => {
    const image = await renderTextPng({ txt: "HHH", w: "300", h: "100", "txt-size": "20", "txt-pad": "0", bg: "fff" });
    const box = await inkBox(image, WHITE);
    expect(box.left).toBeLessThan(5);
    expect(box.top).toBeLessThan(10);
  });

  it("is rejected without txt", async () => {
    await expect(renderText({}, { accept: "", loadLayer: noLayers })).rejects.toMatchObject({ status: 400 });
  });
});

describe("output", () => {
  const contentType = async (input: Buffer, params: Record<string, string>, accept = "") =>
    (await render(input, params, { accept, loadLayer: noLayers })).contentType;

  it("keeps the source format", async () => {
    const png = await solid(10, 10, "red");
    expect(await contentType(png, { w: "5" })).toBe("image/png");
    expect(await contentType(await sharp(png).jpeg().toBuffer(), { w: "5" })).toBe("image/jpeg");
  });

  it.each([
    ["jpg", "image/jpeg"],
    ["pjpg", "image/jpeg"],
    ["png8", "image/png"],
    ["png32", "image/png"],
    ["webp", "image/webp"],
    ["avif", "image/avif"],
    ["gif", "image/gif"],
  ])("fm=%s returns %s", async (fm, expected) => {
    const { body, contentType: type } = await render(await solid(10, 10, "red"), { fm }, { accept: "", loadLayer: noLayers });
    expect(type).toBe(expected);
    expect((await sharp(body).metadata()).width).toBe(10);
  });

  it("negotiates auto=format with Accept", async () => {
    const png = await solid(10, 10, "red");
    expect(await contentType(png, { auto: "format" }, "image/avif,image/webp,*/*")).toBe("image/avif");
    expect(await contentType(png, { auto: "format" }, "image/webp,*/*")).toBe("image/webp");
    expect(await contentType(png, { auto: "format", fm: "jpg" }, "*/*")).toBe("image/jpeg");
  });

  it("selects the format by transparency with auto=compress", async () => {
    expect(await contentType(await solid(10, 10, "red"), { auto: "compress" })).toBe("image/jpeg");
    expect(await contentType(await solid(10, 10, "transparent"), { auto: "compress" })).toBe("image/png");
  });

  it("flattens transparency onto white for JPEG", async () => {
    const { body } = await render(await solid(10, 10, "transparent"), { fm: "jpg" }, { accept: "", loadLayer: noLayers });
    expect((await pixels(body)).at(5, 5)).toEqual(WHITE);
  });

  it("rejects an unsupported image as 422", async () => {
    await expect(render(Buffer.from("nope"), { w: "1" }, { accept: "", loadLayer: noLayers })).rejects.toMatchObject({
      status: 422,
    });
  });
});
