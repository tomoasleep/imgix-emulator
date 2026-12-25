import { describe, expect, it } from "vitest";
import { layerIndexes, layerParams, parseLength, parseParams } from "../src/params.ts";

describe("parseParams", () => {
  it("decodes percent encoding and plus signs", () => {
    expect(parseParams("txt=Hello%2C+World&w=100")).toEqual({ txt: "Hello, World", w: "100" });
  });

  it("decodes base64 variants, with or without an index", () => {
    const encode = (text: string) => Buffer.from(text).toString("base64url");
    expect(parseParams(`txt64=${encode("こんにちは?")}&txt[1]64=${encode("a")}&txt64[2]=${encode("b")}`)).toEqual({
      txt: "こんにちは?",
      "txt[1]": "a",
      "txt[2]": "b",
    });
  });

  it("combines repeated auto values", () => {
    expect(parseParams("auto=compress&auto=format")).toEqual({ auto: "compress,format" });
  });

  it("applies source defaults under the URL parameters", () => {
    expect(parseParams("auto=format&w=10", { auto: "compress", q: "50" })).toEqual({ auto: "format", w: "10", q: "50" });
  });

  it.each(["0", "1"])("does not let dpr=%s override a source default", (dpr) => {
    expect(parseParams(`dpr=${dpr}`, { dpr: "2" })).toEqual({ dpr: "2" });
  });
});

describe("layers", () => {
  const params = {
    txt: "a",
    "txt-size": "10",
    "txt[2]": "b",
    "txt-size[2]": "20",
    mark: "/a.png",
    "mark-w": "5",
    "mark[1]": "/b.png",
    "mark-x[1]": "7",
  };

  it("lists layer indexes in drawing order", () => {
    expect(layerIndexes(params, ["txt"])).toEqual([0, 2]);
    expect(layerIndexes(params, ["mark"])).toEqual([0, 1]);
  });

  it("keeps image layer styles separate", () => {
    expect(layerParams(params, "mark", 0)).toEqual({ mark: "/a.png", "mark-w": "5" });
    expect(layerParams(params, "mark", 1)).toEqual({ mark: "/b.png", "mark-x": "7" });
  });

  it("inherits text styles", () => {
    expect(layerParams(params, "txt", 2, { inherit: true })).toEqual({ txt: "b", "txt-size": "20" });
  });
});

describe("parseLength", () => {
  it.each([
    ["20", 40],
    ["1", 2],
    ["-20", -40],
    ["2.5", 5],
    ["0.5", 150],
    ["1.0", 300],
    ["-.5", -150],
  ])("reads %s as %d for a 300px base at dpr 2", (value, expected) => {
    expect(parseLength(value, { base: 300, dpr: 2 })).toBe(expected);
  });

  it("returns undefined when the value is missing or not a number", () => {
    expect(parseLength(undefined, { base: 300, dpr: 1 })).toBeUndefined();
    expect(parseLength("abc", { base: 300, dpr: 1 })).toBeUndefined();
  });
});
