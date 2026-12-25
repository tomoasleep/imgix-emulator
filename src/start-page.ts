import type { Source } from "./config.ts";

export function startPage(sources: Source[], port: string): string {
  const rows = sources
    .map(({ name, type }) => `<li><code>http://${name}.localhost${port}/</code> (${type})</li>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>imgix-emulator</title>
<style>
body { font: 16px/1.6 system-ui, sans-serif; max-width: 48rem; margin: 3rem auto; padding: 0 1rem }
textarea { box-sizing: border-box; width: 100%; font: 14px/1.5 ui-monospace, monospace }
</style>
<h1>imgix-emulator</h1>
<form action="/_open">
<p><label for="url">Paste an imgix URL to open it on this emulator:</label></p>
<textarea id="url" name="url" rows="5" required></textarea>
<p><button>Open</button></p>
</form>
<h2>Sources</h2>
<ul>${rows}</ul>
</html>
`;
}
