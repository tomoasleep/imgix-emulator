import { createHash, createHmac } from "node:crypto";

export function verifySignature(target: string, token: string): boolean {
  const match = target.match(/^(.*)[?&]s=([^&]*)$/s);
  if (!match) return false;
  const [, base, signature] = match;
  return createHash("md5").update(token + base).digest("hex") === signature;
}

export function originSignature(request: {
  key: string;
  requestId: string;
  timestamp: number;
  host: string;
  path: string;
}): string {
  const { key, requestId, timestamp, host, path } = request;
  return `v1,${createHmac("sha256", key).update(`${requestId}.${timestamp}.${host}.${path}`).digest("hex")}`;
}
