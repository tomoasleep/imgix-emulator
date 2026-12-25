import { describe, expect, it } from "vitest";
import { createOrigin } from "../src/origin.ts";
import { originSignature } from "../src/signing.ts";
import { startFiles } from "./helpers.ts";

const png = { body: "image", type: "image/png" };

describe("web_proxy origin", () => {
  it("fetches the URL in the path", async () => {
    const { url } = await startFiles({ "/a b.png?x=1": png });
    const origin = createOrigin({ name: "proxy", type: "web_proxy", secureUrlToken: "t" });
    expect(await origin.fetch(`${url}/a%20b.png?x=1`)).toEqual({ body: Buffer.from("image"), contentType: "image/png" });
  });

  it("sends the configured origin authentication", async () => {
    const { url, requests } = await startFiles({ "/a.png": png });
    const origin = createOrigin({
      name: "proxy",
      type: "web_proxy",
      secureUrlToken: "t",
      basicAuth: { username: "user", password: "pass" },
      requestHandshake: "hello",
      requestSigningKey: "key",
    });
    await origin.fetch(`${url}/a.png`);
    const headers = requests[0]!.headers;
    expect(headers.authorization).toBe(`Basic ${Buffer.from("user:pass").toString("base64")}`);
    expect(headers["x-imgix-origin-secret"]).toBe("hello");
    expect(headers["x-imgix-signature"]).toBe(
      originSignature({
        key: "key",
        requestId: headers["x-imgix-signature-request-id"] as string,
        timestamp: Number(headers["x-imgix-signature-timestamp"]),
        host: headers["x-imgix-signature-host"] as string,
        path: "/a.png",
      }),
    );
  });

  it("reports a missing asset as 404", async () => {
    const { url } = await startFiles({});
    const origin = createOrigin({ name: "proxy", type: "web_proxy", secureUrlToken: "t" });
    await expect(origin.fetch(`${url}/a.png`)).rejects.toMatchObject({ status: 404 });
  });

  it("rejects a path that is not a URL as 400", async () => {
    const origin = createOrigin({ name: "proxy", type: "web_proxy", secureUrlToken: "t" });
    await expect(origin.fetch("a.png")).rejects.toMatchObject({ status: 400 });
  });

  it("resolves a relative layer against the host of the base image", () => {
    const origin = createOrigin({ name: "proxy", type: "web_proxy", secureUrlToken: "t" });
    expect(origin.resolve("/logo.png", "https://example.com/images/a.png")).toBe("https://example.com/logo.png");
  });
});

describe("web_folder origin", () => {
  it("appends the path to the base URL", async () => {
    const { url } = await startFiles({ "/images/日本 語.png": png });
    const origin = createOrigin({ name: "web", type: "web_folder", baseUrl: `${url}/images/` });
    expect((await origin.fetch("日本 語.png")).contentType).toBe("image/png");
  });
});

describe("s3 origin", () => {
  const credentials = { accessKeyId: "id", secretAccessKey: "secret" };

  it("gets the object under the prefix with a signed path-style request", async () => {
    const { url, requests } = await startFiles({ "/my-bucket/some/prefix/dir/a b.png?x-id=GetObject": png });
    const origin = createOrigin({
      name: "s3",
      type: "s3",
      bucket: "my-bucket",
      endpoint: url,
      prefix: "/some/prefix/",
      ...credentials,
    });
    expect(await origin.fetch("dir/a b.png")).toEqual({ body: Buffer.from("image"), contentType: "image/png" });
    expect(requests[0]!.headers.authorization).toContain("Credential=id/");
  });

  it("reports a missing object as 404", async () => {
    const { url } = await startFiles({});
    const origin = createOrigin({ name: "s3", type: "s3", bucket: "b", endpoint: url, ...credentials });
    await expect(origin.fetch("a.png")).rejects.toMatchObject({ status: 404 });
  });

  it("reports why the endpoint could not be reached", async () => {
    const origin = createOrigin({ name: "s3", type: "s3", bucket: "b", endpoint: "http://localhost:1", ...credentials });
    await expect(origin.fetch("a.png")).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("ECONNREFUSED"),
    });
  });

  it("resolves a relative layer inside the bucket, ignoring its parameters", () => {
    const origin = createOrigin({ name: "s3", type: "s3", bucket: "b", ...credentials });
    expect(origin.resolve("/logos/a%20b.png?w=10", "dir/base.png")).toBe("logos/a b.png");
  });
});
