import { parse } from "yaml";
import type { Params } from "./params.ts";

type SourceBase = {
  name: string;
  domains?: string[];
  secureUrlToken?: string;
  defaultParams?: Params;
};

type OriginAuth = {
  basicAuth?: { username: string; password: string };
  requestHandshake?: string;
  requestSigningKey?: string;
};

export type WebProxySource = SourceBase & OriginAuth & { type: "web_proxy"; secureUrlToken: string };

export type WebFolderSource = SourceBase & OriginAuth & { type: "web_folder"; baseUrl: string };

export type S3Source = SourceBase & {
  type: "s3";
  bucket: string;
  prefix?: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
};

export type Source = WebProxySource | WebFolderSource | S3Source;

export type Config = {
  host: string;
  port: number;
  fontsDir?: string;
  sources: Source[];
};

const requiredFields: Record<Source["type"], string[]> = {
  web_proxy: ["secureUrlToken"],
  web_folder: ["baseUrl"],
  s3: ["bucket"],
};

export function parseConfig(yaml: string, env: NodeJS.ProcessEnv): Config {
  const expanded = yaml.replace(/\$\{(\w+)\}/g, (_, name: string) => {
    const value = env[name];
    if (value === undefined) throw new Error(`Environment variable ${name} is not set`);
    return value;
  });
  const config: Config = { host: "127.0.0.1", port: 8080, ...parse(expanded) };
  for (const source of config.sources) {
    const required = requiredFields[source.type];
    if (!required) throw new Error(`Source ${source.name}: unknown type ${source.type}`);
    for (const field of required) {
      if (!(field in source)) throw new Error(`Source ${source.name}: ${field} is required`);
    }
    if (source.defaultParams) {
      source.defaultParams = Object.fromEntries(
        Object.entries(source.defaultParams).map(([name, value]) => [name, String(value)]),
      );
    }
    if (source.type === "s3" && source.endpoint && !/^https?:/.test(source.endpoint)) {
      source.endpoint = `https://${source.endpoint}`;
    }
  }
  return config;
}

export function findSource(sources: Source[], host: string): Source | undefined {
  const hostname = host.replace(/:\d+$/, "").toLowerCase();
  return sources.find((source) =>
    [`${source.name}.imgix.net`, `${source.name}.localhost`, ...(source.domains ?? [])].includes(hostname),
  );
}
