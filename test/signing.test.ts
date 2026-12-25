import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { originSignature, verifySignature } from "../src/signing.ts";

const ImgixClient: typeof import("@imgix/js-core").default = createRequire(import.meta.url)("@imgix/js-core");
const token = "test-token";
const client = new ImgixClient({ domain: "assets.imgix.net", secureURLToken: token });
const target = (url: string) => url.replace("https://assets.imgix.net", "");

describe("verifySignature", () => {
  it.each([
    ["a plain path", client.buildURL("users/1.png", {})],
    ["parameters", client.buildURL("users/1.png", { w: 400, h: 300, txt: "Hello, 世界" })],
    ["a base64 parameter", client.buildURL("users/1.png", { txt64: "a & b + ü" })],
    ["a non-ASCII path", client.buildURL("ユーザー/a b+c.png", { w: 1 })],
    ["a web proxy path", client.buildURL("https://example.com/a.png?x=1&y=2", { w: 1 })],
  ])("accepts a URL with %s signed by the official client", (_, url) => {
    expect(verifySignature(target(url), token)).toBe(true);
  });

  it("rejects a changed parameter", () => {
    const url = target(client.buildURL("a.png", { w: 100 }));
    expect(verifySignature(url.replace("w=100", "w=200"), token)).toBe(false);
  });

  it("rejects another token", () => {
    expect(verifySignature(target(client.buildURL("a.png", { w: 1 })), "other")).toBe(false);
  });

  it("rejects an unsigned URL", () => {
    expect(verifySignature("/a.png?w=1", token)).toBe(false);
  });
});

describe("originSignature", () => {
  it("matches the example in the imgix documentation", () => {
    expect(
      originSignature({
        key: "abcd1234",
        requestId: "a3c1f07cd7f9dc17fe9352dd391aa052f90ba51df95231f09fadc760b8457564",
        timestamp: 1709332618,
        host: "www.examplesite.com",
        path: "/example_url.png",
      }),
    ).toBe("v1,92b7abfb7adc9290d1f1f64d91c11a27e35126ed8c20d1cf5a45f3e8c9fc03f6");
  });
});
