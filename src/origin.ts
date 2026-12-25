import { randomBytes } from "node:crypto";
import { GetObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import type { S3Source, Source, WebFolderSource, WebProxySource } from "./config.ts";
import { HttpError } from "./errors.ts";
import { originSignature } from "./signing.ts";

export type Asset = { body: Buffer; contentType: string };

export type Origin = {
  fetch(path: string): Promise<Asset>;
  resolve(reference: string, basePath: string): string;
};

export async function fetchUrl(url: string | URL, headers: Record<string, string> = {}): Promise<Asset> {
  const response = await fetch(url, { headers }).catch((error: Error) => {
    throw new HttpError(502, `Could not fetch ${url}: ${error.cause ?? error.message}`);
  });
  if (!response.ok) {
    throw new HttpError(response.status < 500 ? 404 : 502, `Origin returned ${response.status} for ${url}`);
  }
  return {
    body: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get("content-type") ?? "application/octet-stream",
  };
}

function authHeaders(source: WebProxySource | WebFolderSource, url: URL): Record<string, string> {
  const headers: Record<string, string> = {};
  if (source.basicAuth) {
    const { username, password } = source.basicAuth;
    headers.authorization = `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
  }
  if (source.requestHandshake) headers["x-imgix-origin-secret"] = source.requestHandshake;
  if (source.requestSigningKey) {
    const requestId = randomBytes(32).toString("hex");
    const timestamp = Math.floor(Date.now() / 1000);
    headers["x-imgix-signature-request-id"] = requestId;
    headers["x-imgix-signature-timestamp"] = String(timestamp);
    headers["x-imgix-signature-host"] = url.host;
    headers["x-imgix-signature"] = originSignature({
      key: source.requestSigningKey,
      requestId,
      timestamp,
      host: url.host,
      path: url.pathname,
    });
  }
  return headers;
}

function pathOnly(reference: string): string {
  return decodeURIComponent(new URL(reference, "http://source/").pathname.slice(1));
}

function webProxyOrigin(source: WebProxySource): Origin {
  return {
    async fetch(path) {
      if (!/^https?:\/\//.test(path)) {
        throw new HttpError(400, `Web Proxy path must be an absolute URL: ${path}`);
      }
      const url = new URL(path);
      return fetchUrl(url, authHeaders(source, url));
    },
    resolve: (reference, basePath) => new URL(reference, basePath).href,
  };
}

function webFolderOrigin(source: WebFolderSource): Origin {
  return {
    async fetch(path) {
      const url = new URL(`${source.baseUrl.replace(/\/$/, "")}/${path.split("/").map(encodeURIComponent).join("/")}`);
      return fetchUrl(url, authHeaders(source, url));
    },
    resolve: pathOnly,
  };
}

function s3Origin(source: S3Source): Origin {
  const { accessKeyId, secretAccessKey } = source;
  const client = new S3Client({
    region: source.region ?? "us-east-1",
    ...(source.endpoint && { endpoint: source.endpoint, forcePathStyle: true }),
    ...(accessKeyId && secretAccessKey && { credentials: { accessKeyId, secretAccessKey } }),
  });
  const prefix = source.prefix?.replace(/^\/|\/$/g, "");
  return {
    async fetch(path) {
      const key = prefix ? `${prefix}/${path}` : path;
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: source.bucket, Key: key }));
        return {
          body: Buffer.from(await object.Body!.transformToByteArray()),
          contentType: object.ContentType ?? "application/octet-stream",
        };
      } catch (error) {
        const missing = error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404;
        const { name, message, code } = error as Error & { code?: string };
        const reason = [name, code, message].filter(Boolean).join(" ");
        throw new HttpError(missing ? 404 : 502, `Could not get s3://${source.bucket}/${key}: ${reason}`);
      }
    },
    resolve: pathOnly,
  };
}

export function createOrigin(source: Source): Origin {
  switch (source.type) {
    case "web_proxy":
      return webProxyOrigin(source);
    case "web_folder":
      return webFolderOrigin(source);
    case "s3":
      return s3Origin(source);
  }
}
