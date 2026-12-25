#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { GlobalFonts } from "@napi-rs/canvas";
import { parseConfig } from "./config.ts";
import { createEmulator } from "./server.ts";

const { values } = parseArgs({
  options: {
    config: { type: "string", short: "c", default: "imgix-emulator.yml" },
    host: { type: "string" },
    port: { type: "string", short: "p" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help) {
  console.log("Usage: imgix-emulator [--config imgix-emulator.yml] [--host 127.0.0.1] [--port 8080]");
  process.exit();
}

const config = parseConfig(readFileSync(values.config, "utf8"), process.env);
const host = values.host ?? config.host;
const port = Number(values.port ?? config.port);
if (config.fontsDir) GlobalFonts.loadFontsFromDir(config.fontsDir);

createEmulator(config).listen(port, host, () => {
  console.log(`imgix-emulator is running at http://localhost:${port}`);
  for (const { name, type } of config.sources) console.log(`  http://${name}.localhost:${port} (${type})`);
});
