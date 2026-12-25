import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import sharp, { type Color } from "sharp";
import { onTestFinished } from "vitest";

export async function startHttp(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function startFiles(files: Record<string, { body: Buffer | string; type: string }>) {
  const requests: IncomingMessage[] = [];
  const url = await startHttp((req, res) => {
    requests.push(req);
    const file = files[decodeURIComponent(req.url!)];
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": file.type }).end(file.body);
  });
  return { url, requests };
}

export function solid(width: number, height: number, background: Color) {
  return sharp({ create: { width, height, channels: 4, background } }).png().toBuffer();
}

export async function pixels(body: Buffer) {
  const { data, info } = await sharp(body).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    at: (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4)],
  };
}
