import { describe, expect, it } from "vitest";
import { parseFont } from "../src/render/font.ts";

describe("parseFont", () => {
  it.each([
    [{}, "Helvetica Neue", 400, "normal"],
    [{ "txt-font": "Hiragino Sans W6" }, "Hiragino Sans", 600, "normal"],
    [{ "txt-font": "Avenir Next Condensed,Bold" }, "Avenir Next Condensed", 700, "normal"],
    [{ "txt-font": "Avenir-Black" }, "Avenir", 900, "normal"],
    [{ "txt-font": "Futura Condensed Medium" }, "Futura Condensed", 500, "normal"],
    [{ "txt-font": "sans-serif,bold,italic" }, "sans-serif", 700, "italic"],
    [{ "txt-font": "sans-serif", "txt-weight": "600", "txt-style": "italic" }, "sans-serif", 700, "italic"],
    [{ "txt-font": "Avenir-Black", "txt-weight": "normal" }, "Avenir", 400, "normal"],
  ] as [Record<string, string>, string, number, string][])("reads %j", (params, family, weight, style) => {
    expect(parseFont(params)).toEqual({ family, weight, style });
  });
});
