import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type Config, findSource, type Source } from "./config.ts";
import { HttpError } from "./errors.ts";
import { type Asset, createOrigin, fetchUrl, type Origin } from "./origin.ts";
import { type Params, parseParams } from "./params.ts";
import { render, renderText } from "./render/index.ts";
import { verifySignature } from "./signing.ts";
import { startPage } from "./start-page.ts";

type Result = Asset & { params: Params };

const nonRenderingParams = new Set(["s", "expires", "dl", "ixlib", "ixid"]);

const isAbsolute = (reference: string) => /^https?:\/\//i.test(reference);

function splitUrl(url: string): { host: string; target: string } {
  const [, host, target] = url.match(/^https?:\/\/([^/?#]+)([^#]*)/i)!;
  return { host: host!, target: target || "/" };
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path.slice(1));
  } catch {
    throw new HttpError(400, `Malformed path: ${path}`);
  }
}

function createRenderer({ sources }: Config) {
  const origins = new Map<Source, Origin>(sources.map((source) => [source, createOrigin(source)]));

  async function fetchReference(url: string): Promise<Asset> {
    const { host, target } = splitUrl(url);
    const source = findSource(sources, host);
    return source ? serve(source, target, "") : fetchUrl(url);
  }

  async function serve(source: Source, target: string, accept: string): Promise<Result> {
    if (source.secureUrlToken && !verifySignature(target, source.secureUrlToken)) {
      throw new HttpError(403, `Invalid or missing signature for source ${source.name}: ${target}`);
    }
    const [rawPath, query] = target.split(/\?(.*)/s) as [string, string | undefined];
    const params = parseParams(query ?? "", source.defaultParams);
    if (params.expires && Number(params.expires) <= Date.now() / 1000) {
      throw new HttpError(404, `The URL expired at ${params.expires}`);
    }

    const origin = origins.get(source)!;
    const path = decodePath(rawPath);
    const context = {
      accept,
      loadLayer: async (reference: string) =>
        (await (isAbsolute(reference) ? fetchReference(reference) : origin.fetch(origin.resolve(reference, path)))).body,
    };
    if (path === "~text") return { ...(await renderText(params, context)), params };

    const emulated = source.type === "web_proxy" && isAbsolute(path) && findSource(sources, splitUrl(path).host);
    const asset = await (emulated ? fetchReference(path) : origin.fetch(path));
    const isImage = /^(image\/|application\/octet-stream)/.test(asset.contentType);
    const isRequested = Object.keys(params).some((name) => !nonRenderingParams.has(name));
    if (!isImage || !isRequested) return { ...asset, params };
    return { ...(await render(asset.body, params, context)), params };
  }

  return serve;
}

function responseHeaders({ contentType, params }: Result): Record<string, string> {
  return {
    "content-type": contentType,
    "access-control-allow-origin": "*",
    "cache-control": params.expires
      ? `max-age=${Math.floor(Number(params.expires) - Date.now() / 1000)}`
      : "no-cache",
    ...(params.auto?.includes("format") && { vary: "Accept" }),
    ...(params.dl !== undefined && {
      "content-disposition": params.dl ? `attachment; filename*=UTF-8''${encodeURIComponent(params.dl)}` : "attachment",
    }),
  };
}

function openUrl(sources: Source[], url: string, port: string): string {
  if (!isAbsolute(url)) throw new HttpError(400, `Not an absolute URL: ${url}`);
  const { host, target } = splitUrl(url.trim());
  const source = findSource(sources, host);
  if (!source) throw new HttpError(404, `No source is configured for ${host}`);
  return `http://${source.name}.localhost${port}${target.replace(/[^\x21-\x7e]+/g, encodeURIComponent)}`;
}

export function createEmulator(config: Config): Server {
  const serve = createRenderer(config);

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const host = request.headers.host ?? "";
    const target = request.url!;
    const source = findSource(config.sources, host);
    if (source) {
      const result = await serve(source, target, request.headers.accept ?? "");
      response.writeHead(200, responseHeaders(result)).end(result.body);
      return;
    }

    const port = host.match(/:\d+$/)?.[0] ?? "";
    const { pathname, searchParams } = new URL(target, "http://emulator");
    if (pathname === "/_open") {
      response.writeHead(302, { location: openUrl(config.sources, searchParams.get("url") ?? "", port) }).end();
    } else if (pathname === "/") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(startPage(config.sources, port));
    } else {
      throw new HttpError(404, `No source is configured for ${host}`);
    }
  }

  return createServer((request, response) => {
    handle(request, response).catch((error: Error) => {
      const status = error instanceof HttpError ? error.status : 500;
      console.error(`${status} ${request.headers.host}${request.url}\n  ${status === 500 ? error.stack : error.message}`);
      response.writeHead(status, { "content-type": "text/plain; charset=utf-8" }).end(`${error.message}\n`);
    });
  });
}
