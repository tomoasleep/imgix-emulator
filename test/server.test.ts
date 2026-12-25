import { createHash } from "node:crypto";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, onTestFinished } from "vitest";
import type { Config, Source } from "../src/config.ts";
import { createEmulator } from "../src/server.ts";
import { pixels, solid, startFiles } from "./helpers.ts";

const TOKEN = "token";
const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];

async function startEmulator(sources: Source[]) {
  const config: Config = { host: "127.0.0.1", port: 0, sources };
  const server = createEmulator(config);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return (host: string, path: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }>((resolve, reject) => {
      request({ host: "127.0.0.1", port, path, headers: { host, ...headers } }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({ status: response.statusCode!, headers: response.headers, body: Buffer.concat(chunks) }),
        );
      })
        .on("error", reject)
        .end();
    });
}

function sign(target: string) {
  const signature = createHash("md5").update(TOKEN + target).digest("hex");
  return `${target}${target.includes("?") ? "&" : "?"}s=${signature}`;
}

const b64 = (value: string) => Buffer.from(value).toString("base64url");
const proxy: Source = { name: "proxy", type: "web_proxy", secureUrlToken: TOKEN };

async function startFolder(options: Partial<Source> = {}) {
  const files = await startFiles({
    "/red.png": { body: await solid(100, 100, "red"), type: "image/png" },
    "/blue.png": { body: await solid(20, 20, "blue"), type: "image/png" },
    "/octet.png": { body: await solid(100, 100, "red"), type: "application/octet-stream" },
    "/a.txt": { body: "hello", type: "text/plain" },
    "/broken.png": { body: "broken", type: "image/png" },
  });
  const folder = { name: "web", type: "web_folder", baseUrl: files.url, ...options } as Source;
  return { files, get: await startEmulator([folder, proxy]) };
}

describe("rendering", () => {
  it("renders an image of the source selected by the Host header", async () => {
    const { get } = await startFolder();
    const response = await get("web.localhost:8080", "/red.png?w=50");
    expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({ "content-type": "image/png", "access-control-allow-origin": "*" });
    expect((await pixels(response.body)).width).toBe(50);
  });

  it("returns the original file without rendering parameters", async () => {
    const { get } = await startFolder();
    const original = await solid(100, 100, "red");
    expect((await get("web.localhost", "/red.png")).body).toEqual(original);
    expect((await get("web.localhost", "/red.png?ixlib=rb-4.1.1")).body).toEqual(original);
  });

  it("applies the default parameters of the source", async () => {
    const { get } = await startFolder({ defaultParams: { w: "40" } });
    expect((await pixels((await get("web.localhost", "/red.png")).body)).width).toBe(40);
  });

  it("passes non-image assets through", async () => {
    const { get } = await startFolder();
    const response = await get("web.localhost", "/a.txt?w=100");
    expect(response.headers["content-type"]).toBe("text/plain");
    expect(response.body.toString()).toBe("hello");
  });

  it("renders an image served as application/octet-stream", async () => {
    const { get } = await startFolder();
    expect((await get("web.localhost", "/octet.png?auto=compress")).headers["content-type"]).toBe("image/jpeg");
  });

  it("negotiates auto=format", async () => {
    const { get } = await startFolder();
    const response = await get("web.localhost", "/red.png?auto=format", { accept: "image/webp" });
    expect(response.headers).toMatchObject({ "content-type": "image/webp", vary: "Accept" });
  });

  it("sets the download filename from dl", async () => {
    const { get } = await startFolder();
    const response = await get("web.localhost", "/red.png?dl=%E8%B5%A4.png");
    expect(response.headers["content-disposition"]).toBe("attachment; filename*=UTF-8''%E8%B5%A4.png");
  });

  it("renders ~text", async () => {
    const { get } = await startFolder();
    const response = await get("web.localhost", `/~text?txt64=${b64("こんにちは")}&w=300`);
    expect((await pixels(response.body)).width).toBe(300);
  });
});

describe("errors", () => {
  it.each([
    ["/missing.png?w=1", 404],
    ["/broken.png?w=1", 422],
    ["/%E0%A4%A.png", 400],
  ])("%s returns %d", async (path, status) => {
    const { get } = await startFolder();
    expect((await get("web.localhost", path)).status).toBe(status);
  });

  it("returns 404 for an unknown source", async () => {
    const { get } = await startFolder();
    const response = await get("unknown.imgix.net", "/red.png");
    expect(response.status).toBe(404);
    expect(response.body.toString()).toContain("unknown.imgix.net");
  });
});

describe("secure URLs", () => {
  it("requires a valid signature when the source has a token", async () => {
    const { get } = await startFolder({ secureUrlToken: TOKEN });
    expect((await get("web.localhost", "/red.png?w=50")).status).toBe(403);
    expect((await get("web.localhost", sign("/red.png?w=50"))).status).toBe(200);
    expect((await get("web.localhost", sign("/red.png?w=50").replace("w=50", "w=51"))).status).toBe(403);
  });
});

describe("expires", () => {
  const now = () => Math.floor(Date.now() / 1000);

  it("returns 404 after the timestamp", async () => {
    const { get } = await startFolder();
    expect((await get("web.localhost", `/red.png?expires=${now() - 10}`)).status).toBe(404);
  });

  it("sets max-age to the remaining seconds before the timestamp", async () => {
    const { get } = await startFolder();
    const response = await get("web.localhost", `/red.png?expires=${now() + 60}`);
    const maxAge = Number(String(response.headers["cache-control"]).match(/^max-age=(\d+)$/)![1]);
    expect(maxAge).toBeGreaterThan(55);
    expect(maxAge).toBeLessThanOrEqual(60);
  });
});

describe("web proxy", () => {
  it("fetches the encoded URL in the path", async () => {
    const { get, files } = await startFolder();
    const target = sign(`/${encodeURIComponent(`${files.url}/red.png`)}?w=30`);
    expect((await pixels((await get("proxy.localhost", target)).body)).width).toBe(30);
  });

  it("renders an imgix URL in the path inside the emulator", async () => {
    const { get } = await startFolder();
    const target = sign(`/${encodeURIComponent("https://web.imgix.net/red.png?w=80")}?pad=5`);
    expect((await pixels((await get("proxy.localhost", target)).body)).width).toBe(90);
  });
});

describe("layers", () => {
  const corner = "mark-align=top,left&mark-pad=0";

  it("renders a layer served by an emulated source with its own parameters", async () => {
    const { get } = await startFolder();
    const layer = b64("https://web.imgix.net/blue.png?w=40");
    const image = await pixels((await get("web.localhost", `/red.png?${corner}&mark64=${layer}`)).body);
    expect(image.at(39, 39)).toEqual(BLUE);
    expect(image.at(40, 40)).toEqual(RED);
  });

  it("ignores the parameters of a relative layer", async () => {
    const { get } = await startFolder();
    const layer = encodeURIComponent("/blue.png?w=40");
    const image = await pixels((await get("web.localhost", `/red.png?${corner}&mark=${layer}`)).body);
    expect(image.at(19, 19)).toEqual(BLUE);
    expect(image.at(20, 20)).toEqual(RED);
  });

  it("fetches a layer from another host", async () => {
    const { get, files } = await startFolder();
    const image = await pixels((await get("web.localhost", `/red.png?${corner}&mark64=${b64(`${files.url}/blue.png`)}`)).body);
    expect(image.at(10, 10)).toEqual(BLUE);
  });

  it("checks the signature of an emulated layer", async () => {
    const { get, files } = await startFolder();
    const layer = `https://proxy.imgix.net/${encodeURIComponent(`${files.url}/blue.png`)}?w=40`;
    expect((await get("web.localhost", `/red.png?mark64=${b64(layer)}`)).status).toBe(403);
  });
});

describe("start page", () => {
  it("lists the sources", async () => {
    const { get } = await startFolder();
    const response = await get("localhost:8080", "/");
    expect(response.status).toBe(200);
    expect(response.body.toString()).toContain("web.localhost:8080");
  });

  it("redirects an imgix URL to the emulated source without changing its encoding", async () => {
    const { get } = await startFolder();
    const target = sign("/http%3A%2F%2Fexample.com%2Fa.png?txt=a%20b");
    const response = await get("localhost:8080", `/_open?url=${encodeURIComponent(`https://proxy.imgix.net${target}`)}`);
    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(`http://proxy.localhost:8080${target}`);
  });
});
