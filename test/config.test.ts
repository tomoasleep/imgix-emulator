import { describe, expect, it } from "vitest";
import { findSource, parseConfig } from "../src/config.ts";

describe("parseConfig", () => {
  it("reads sources and expands environment variables", () => {
    const config = parseConfig(
      `
sources:
  - name: photos
    type: s3
    bucket: my-photos
    secureUrlToken: \${TOKEN}
`,
      { TOKEN: "secret" },
    );
    expect(config).toEqual({
      host: "127.0.0.1",
      port: 8080,
      sources: [{ name: "photos", type: "s3", bucket: "my-photos", secureUrlToken: "secret" }],
    });
  });

  it("treats an S3 endpoint without a scheme as HTTPS", () => {
    const config = parseConfig("sources: [{ name: a, type: s3, bucket: b, endpoint: s3.example.com }]", {});
    expect(config.sources[0]).toMatchObject({ endpoint: "https://s3.example.com" });
  });

  it("reads default parameters as strings", () => {
    const config = parseConfig("sources: [{ name: a, type: s3, bucket: b, defaultParams: { w: 100, lossless: true } }]", {});
    expect(config.sources[0]!.defaultParams).toEqual({ w: "100", lossless: "true" });
  });

  it("fails when an environment variable is not set", () => {
    expect(() => parseConfig("sources: [{ name: ${MISSING} }]", {})).toThrow("MISSING");
  });

  it("fails for a web proxy source without a token", () => {
    expect(() => parseConfig("sources: [{ name: proxy, type: web_proxy }]", {})).toThrow("secureUrlToken");
  });

  it("fails for an unknown source type", () => {
    expect(() => parseConfig("sources: [{ name: a, type: ftp }]", {})).toThrow("ftp");
  });
});

describe("findSource", () => {
  const { sources } = parseConfig(
    "sources: [{ name: photos, type: s3, bucket: b, domains: [images.example.com] }]",
    {},
  );

  it.each(["photos.imgix.net", "photos.localhost", "photos.localhost:8080", "images.example.com", "PHOTOS.imgix.net"])(
    "finds the source for %s",
    (host) => {
      expect(findSource(sources, host)?.name).toBe("photos");
    },
  );

  it.each(["localhost:8080", "other.imgix.net", "photos.example.com"])("does not match %s", (host) => {
    expect(findSource(sources, host)).toBeUndefined();
  });
});
